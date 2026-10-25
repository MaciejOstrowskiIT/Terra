import { afterEach, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { GrassWorld } from "../src/world/GrassWorld";
import { defaultConfig, type ChunkData } from "../src/world/types";
import type { ChunkManager } from "../src/world/ChunkManager";
import { StreamingBudget } from "../src/core/StreamingBudget";
import {
  generateGrassTile,
  type GrassTileInput,
  type GrassTileOutput,
} from "../src/world/GrassTileData";
import { GrassExclusion } from "../src/world/GrassExclusion";
import type { BuildingService } from "../src/building/BuildingService";
class WorkerStub {
  static all: WorkerStub[] = [];
  onmessage?: (event: MessageEvent<GrassTileOutput>) => void;
  onerror?: () => void;
  jobs: GrassTileInput[] = [];
  terminate = vi.fn();
  constructor() {
    WorkerStub.all.push(this);
  }
  postMessage(job: GrassTileInput) {
    this.jobs.push(job);
  }
  complete() {
    this.onmessage?.({
      data: generateGrassTile(this.jobs.at(-1)!),
    } as MessageEvent<GrassTileOutput>);
  }
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  WorkerStub.all = [];
});
function fixture() {
  vi.stubGlobal("Worker", WorkerStub);
  let time = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => time);
  const data: ChunkData = {
    gridResolution: 1,
    positions: new Float32Array([0, 10, 0, 16, 10, 0, 0, 10, 16, 16, 10, 16]),
    normals: new Float32Array(12),
    colors: new Float32Array(12).fill(0.2),
    indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
    grassCoverage: new Float32Array(4).fill(1),
    details: [],
  };
  const chunks = {
    chunks: new Map([["0,0", { data, morph: { active: false } }]]),
    prepareDecorations: vi.fn(),
    supersedeDecoration: vi.fn(),
  } as unknown as ChunkManager;
  const scene = new THREE.Scene(),
    config = { ...defaultConfig, chunkSize: 16, grassDistance: 16 };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(8, 12, 8);
  const budget = new StreamingBudget(3),
    grass = new GrassWorld(scene, config, chunks, budget);
  const update = (dt = 0) => {
    time += dt;
    budget.beginFrame();
    grass.update(camera);
  };
  return { grass, config, camera, scene, update, chunks };
}
it("streams bounded visual grass, applies density locally, and releases render objects", () => {
  const f = fixture();
  f.update();
  expect(WorkerStub.all).toHaveLength(1);
  WorkerStub.all[0].complete();
  f.update(30);
  f.update(600);
  expect(f.grass.stats.clumps).toBe(2048);
  expect(f.chunks.prepareDecorations).toHaveBeenCalledOnce();
  f.config.grassDensity = 0.5;
  f.update();
  expect(f.grass.stats.clumps).toBe(1024);
  f.config.grassEnabled = false;
  f.update();
  expect(f.grass.stats.tiles).toBe(0);
  expect(WorkerStub.all[0].terminate).toHaveBeenCalledOnce();
  f.grass.dispose();
  expect(f.scene.children).toHaveLength(0);
});
function grassMesh(scene: THREE.Scene): THREE.InstancedMesh {
  return scene.getObjectByName("ground-grass") as THREE.InstancedMesh;
}
it("anchors every clump to its terrain translation and reveals without changing instance counts or transforms", () => {
  const f = fixture();
  f.update();
  WorkerStub.all[0].complete();
  f.update(30);
  const mesh = grassMesh(f.scene),
    roots = mesh.geometry.getAttribute("grassRoot");
  const basis = mesh.geometry.getAttribute("grassBasis");
  expect(mesh.userData.grassReveal).toBe(0);
  expect(mesh.count).toBe(2048);
  const matrices = mesh.instanceMatrix.array.slice();
  for (let i = 0; i < mesh.count; i++) {
    expect(roots.getX(i)).toBe(matrices[i * 16 + 12]);
    expect(roots.getY(i)).toBe(matrices[i * 16 + 13]);
    expect(roots.getZ(i)).toBe(matrices[i * 16 + 14]);
    expect(basis.getX(i)).toBe(matrices[i * 16]);
    expect(basis.getY(i)).toBe(matrices[i * 16 + 8]);
  }
  f.update(450);
  expect(mesh.userData.grassReveal).toBeCloseTo(0.5);
  expect(mesh.count).toBe(2048);
  expect(mesh.instanceMatrix.array).toEqual(matrices);
  f.update(450);
  expect(mesh.userData.grassReveal).toBe(1);
  f.grass.dispose();
});
it("waits for shader preparation before starting the reveal", () => {
  const f = fixture();
  vi.mocked(f.chunks.prepareDecorations).mockImplementation((root) => {
    root.visible = false;
  });
  f.update();
  WorkerStub.all[0].complete();
  f.update(30);
  const mesh = grassMesh(f.scene);
  f.update(2000);
  expect(mesh.userData.grassReveal).toBe(0);
  mesh.visible = true;
  f.update();
  expect(mesh.userData.grassReveal).toBe(0);
  f.update(450);
  expect(mesh.userData.grassReveal).toBeCloseTo(0.5);
  f.grass.dispose();
});
it("keeps the outer tile ring until all its roots have passed the distance fade", () => {
  const f = fixture();
  f.update();
  WorkerStub.all[0].complete();
  f.update(30);
  f.update(1000);
  const mesh = grassMesh(f.scene);
  // Center is outside the request radius, but the tile's nearest roots are
  // still within the 16 m draw distance. Do not remove the whole patch early.
  f.camera.position.x = 38;
  f.update(300);
  expect(grassMesh(f.scene)).toBe(mesh);
  expect(f.chunks.supersedeDecoration).not.toHaveBeenCalled();
  f.camera.position.x = 60;
  f.update(300);
  expect(f.scene.getObjectByName("ground-grass")).toBeUndefined();
  f.grass.dispose();
});
it("switches LOD in place without hiding tiles, re-uploading attributes or scheduling preparation", () => {
  const f = fixture();
  f.config.grassDistance = 56;
  f.update();
  WorkerStub.all[0].complete();
  f.update(30);
  f.update(1000);
  const near = grassMesh(f.scene);
  const geometry = near.geometry;
  const matrixVersion = near.instanceMatrix.version;
  const roots = geometry.getAttribute(
    "grassRoot",
  ) as THREE.InstancedBufferAttribute;
  const rootVersion = roots.version;
  expect(geometry.drawRange.count).toBe(105);
  f.camera.position.x = 50;
  f.update(300);
  const far = grassMesh(f.scene);
  expect(far).toBe(near);
  expect(far.geometry).toBe(geometry);
  expect(geometry.drawRange.count).toBe(45);
  expect(far.visible).toBe(true);
  expect(far.userData.grassReveal).toBe(1);
  f.camera.position.x = 43;
  f.update(300);
  expect(grassMesh(f.scene)).toBe(near);
  expect(geometry.drawRange.count).toBe(105);
  expect(near.instanceMatrix.version).toBe(matrixVersion);
  expect(roots.version).toBe(rootVersion);
  expect(f.chunks.prepareDecorations).toHaveBeenCalledOnce();
  expect(f.chunks.supersedeDecoration).not.toHaveBeenCalled();
  expect(near.userData.grassReveal).toBe(1);
  expect(near.geometry.getAttribute("grassRoot").getY(0)).toBeCloseTo(9.965);
  f.grass.dispose();
});
it("rejects an async result after leaving its tile and after world reset", () => {
  const f = fixture();
  f.update();
  const old = WorkerStub.all[0];
  f.camera.position.set(500, 12, 500);
  f.update(300);
  old.complete();
  f.update();
  expect(f.grass.stats.clumps).toBe(0);
  expect(f.grass.stats.stale).toBeGreaterThan(0);
  f.grass.reset();
  old.complete();
  f.update();
  expect(f.grass.stats.tiles).toBe(0);
  f.grass.dispose();
});
it("creates no grass jobs for reserved sandboxes or disabled graphics", () => {
  const f = fixture();
  f.config.seed = "blank";
  f.update();
  expect(WorkerStub.all).toHaveLength(0);
  f.config.seed = "blankgrass";
  f.update();
  expect(WorkerStub.all).toHaveLength(0);
  f.grass.dispose();
});
it("invalidates cached triangle masks after cave entrance clipping changes", () => {
  const f = fixture();
  f.update();
  WorkerStub.all[0].complete();
  f.update(30);
  f.update(600);
  const data = f.chunks.chunks.get("0,0")!.data;
  data.indices = new Uint32Array();
  data.entranceRevision = "clipped";
  f.update(300);
  WorkerStub.all[0].complete();
  f.update(30);
  expect(f.grass.stats.clumps).toBe(0);
  f.grass.dispose();
});
it("updates conservative grass clearance when foundations are built or removed", () => {
  const mask = new GrassExclusion();
  const buildings = {
    revision: 1,
    pieces: new Map([["base", { type: "foundation", position: [0, 10, 0] }]]),
  } as unknown as BuildingService;
  mask.update(new THREE.Vector3(), buildings);
  expect(mask.pixels[64 * 128 + 64]).toBe(255);
  expect(mask.pixels[80 * 128 + 80]).toBe(0);
  const empty = {
    revision: 2,
    pieces: new Map(),
  } as unknown as BuildingService;
  mask.update(new THREE.Vector3(), empty);
  expect(mask.pixels[64 * 128 + 64]).toBe(0);
  mask.dispose();
});
