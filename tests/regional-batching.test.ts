import { afterEach, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { DetailResources, TerrainChunk } from "../src/world/TerrainChunk";
import { RegionalVegetationBatches } from "../src/world/RegionalVegetationBatches";
import type { ChunkData } from "../src/world/types";
import {
  defaultConfig,
  type ChunkRequest,
  type ChunkResponse,
} from "../src/world/types";
import { ChunkManager } from "../src/world/ChunkManager";
const cleanup: (() => void)[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const f of cleanup.splice(0)) f();
});
it("attaches urgent ground despite an exhausted budget and cancels unfinished decoration jobs on reset", () => {
  class WorkerStub {
    static all: WorkerStub[] = [];
    onmessage: ((e: MessageEvent<ChunkResponse>) => void) | null = null;
    job: ChunkRequest | null = null;
    constructor() {
      WorkerStub.all.push(this);
    }
    postMessage(job: ChunkRequest) {
      this.job = job;
    }
    terminate() {}
  }
  vi.stubGlobal("Worker", WorkerStub);
  vi.stubGlobal("navigator", { hardwareConcurrency: 2 });
  const manager = new ChunkManager(new THREE.Scene(), {
    ...defaultConfig,
    generatorVersion: 2,
    detailDistance: 2,
    renderDistance: 2,
  });
  cleanup.push(() => manager.dispose());
  manager.workBudgetMs = 0;
  let added = 0;
  manager.onAdded = () => added++;
  const position = new THREE.Vector3(10, 0, 10);
  manager.update(position);
  const worker = WorkerStub.all.find((w) => w.job?.x === 0 && w.job.z === 0)!;
  expect(worker).toBeTruthy();
  const job = worker.job!;
  worker.onmessage!(
    new MessageEvent<ChunkResponse>("message", {
      data: {
        id: job.id,
        epoch: job.epoch,
        x: job.x,
        z: job.z,
        detailLevel: job.detailLevel ?? "near",
        data: data(256),
      },
    }),
  );
  manager.update(position);
  const chunk = manager.chunks.get("0,0")!;
  expect(added).toBe(1);
  expect(chunk.terrainMesh.geometry.attributes.position.count).toBeGreaterThan(
    0,
  );
  expect(chunk.detailsPending).toBe(true);
  manager.reset();
  expect(chunk.detailsPending).toBe(false);
  expect(manager.chunks.size).toBe(0);
  expect(manager.regional.pool.stats.active).toBe(0);
  expect(manager.detailResources.batches.stats.active).toBe(0);
});
function data(count = 1): ChunkData {
  return {
    positions: new Float32Array([0, 0, 0, 128, 0, 0, 0, 0, 128, 128, 0, 128]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    colors: new Float32Array(12).fill(1),
    indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
    details: Array.from({ length: count }, (_, i) => ({
      kind: "tree" as const,
      species: "pine" as const,
      x: 10 + (i % 10) * 8,
      y: 2,
      z: 10 + Math.floor(i / 10) * 8,
      scale: 1,
      rotation: i * 0.1,
      tint: 0.5,
      spawnIndex: i,
    })),
  };
}
function setup() {
  const scene = new THREE.Scene(),
    resources = new DetailResources(),
    material = new THREE.MeshStandardNodeMaterial(),
    chunks: TerrainChunk[] = [];
  const manager = new RegionalVegetationBatches(scene, 128, () => {});
  const add = (x: number, z: number) => {
    const chunk = new TerrainChunk(
      data(),
      x,
      z,
      128,
      material,
      resources,
      "regional",
      () => false,
      () => false,
      2,
    );
    chunks.push(chunk);
    scene.add(chunk.group);
    manager.add(chunk, x, z);
    return chunk;
  };
  cleanup.push(() => {
    for (const c of chunks) c.dispose();
    manager.dispose();
    resources.dispose();
    material.dispose();
  });
  const settle = () => {
    for (let i = 0; i < 20 && manager.pending; i++) manager.update(Infinity);
    expect(manager.pending).toBe(0);
  };
  return { scene, manager, add, settle };
}
it("merges adjacent chunks while preserving exact global matrices, colors and source targeting", () => {
  const f = setup(),
    a = f.add(-2, 0),
    b = f.add(-1, 0);
  f.settle();
  expect(f.manager.stats.batches).toBe(2);
  expect(a.resourceMeshes.every((m) => m.parent === null)).toBe(true);
  const combined = f.scene.children.filter(
    (m): m is THREE.InstancedMesh => m instanceof THREE.InstancedMesh,
  );
  for (const source of [a, b].flatMap((c) => c.resourceMeshes)) {
    const batch = combined.find((m) => m.geometry === source.geometry)!;
    expect(batch.count).toBe(2);
    const local = new THREE.Matrix4(),
      world = new THREE.Matrix4();
    source.getMatrixAt(0, local);
    world.multiplyMatrices(source.matrixWorld, local);
    let match = false;
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, local);
      local.premultiply(batch.matrixWorld);
      if (
        local.elements.every((v, k) => Math.abs(v - world.elements[k]) < 1e-5)
      ) {
        match = true;
        const s = new THREE.Color(),
          t = new THREE.Color();
        source.getColorAt(0, s);
        batch.getColorAt(i, t);
        expect(t.toArray()).toEqual(s.toArray());
      }
    }
    expect(match).toBe(true);
  }
  const ray = new THREE.Raycaster(
      new THREE.Vector3(-246, 4, 12),
      new THREE.Vector3(0, 0, -1),
      0,
      3,
    ),
    hits: THREE.Intersection[] = [];
  for (let i = 0; i < 2; i++) {
    hits.length = 0;
    a.raycastResources(ray, hits);
  }
  expect(hits.length).toBeGreaterThan(0);
  expect(
    a.resolveInstance(hits[0].object, hits[0].instanceId!)?.id,
  ).toBeTruthy();
});
it("propagates harvesting immediately and cleans unloaded sources without removing neighbors", () => {
  const f = setup(),
    a = f.add(0, 0),
    b = f.add(1, 0);
  f.settle();
  const id = a.resourceInstances.keys().next().value!;
  expect(a.hideResource(id)).toBe(true);
  for (const mesh of f.scene.children.filter(
    (m): m is THREE.InstancedMesh => m instanceof THREE.InstancedMesh,
  )) {
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(0, m);
    expect(m.determinant()).toBe(0);
  }
  a.dispose();
  f.settle();
  expect(b.resourceInstances.size).toBe(1);
  expect(f.manager.stats.sources).toBe(2);
});
it("keeps originals until preparation is complete and rejects canceled prepared replacements", () => {
  const scene = new THREE.Scene(),
    resources = new DetailResources(),
    material = new THREE.MeshStandardNodeMaterial(),
    prepared: THREE.InstancedMesh[] = [];
  const manager = new RegionalVegetationBatches(scene, 128, (root) => {
    root.visible = false;
    prepared.push(root as THREE.InstancedMesh);
  });
  const a = new TerrainChunk(data(), 0, 0, 128, material, resources),
    b = new TerrainChunk(data(), 1, 0, 128, material, resources);
  scene.add(a.group, b.group);
  manager.add(a, 0, 0);
  manager.add(b, 1, 0);
  manager.update(Infinity);
  expect(a.vegetationMeshes[0].parent).toBe(a.group);
  a.dispose();
  for (const m of prepared) m.visible = true;
  manager.update(Infinity);
  manager.clear();
  expect(scene.children.some((m) => m instanceof THREE.InstancedMesh)).toBe(
    false,
  );
  b.dispose();
  manager.dispose();
  resources.dispose();
  material.dispose();
});
it("splits detail work across frames, preserves mutations during assembly, and releases canceled buffers", () => {
  const resources = new DetailResources(),
    material = new THREE.MeshStandardNodeMaterial(),
    chunk = new TerrainChunk(
      data(256),
      0,
      0,
      128,
      material,
      resources,
      "staged",
      () => false,
      () => false,
      2,
      undefined,
      true,
    );
  cleanup.push(() => {
    chunk.dispose();
    resources.dispose();
    material.dispose();
  });
  expect(chunk.detailsPending).toBe(true);
  expect(chunk.terrainMesh.geometry.attributes.position.count).toBeGreaterThan(
    0,
  );
  let tick = 0;
  vi.spyOn(performance, "now").mockImplementation(() => tick++);
  chunk.advanceDetails(3);
  const id = chunk.resourceInstances.keys().next().value!;
  chunk.hideResource(id);
  let steps = 0;
  while (chunk.detailsPending && steps++ < 50) chunk.advanceDetails(tick + 2);
  expect(steps).toBeGreaterThan(3);
  expect(chunk.detailsPending).toBe(false);
  expect(chunk.resourceInstances.get(id)?.removed).toBe(true);
  const matrix = new THREE.Matrix4();
  for (const m of chunk.resourceMeshes) {
    m.getMatrixAt(0, matrix);
    expect(matrix.determinant()).toBe(0);
  }
  const canceled = new TerrainChunk(
    data(256),
    1,
    0,
    128,
    material,
    resources,
    "staged",
    () => false,
    () => false,
    2,
    undefined,
    true,
  );
  canceled.advanceDetails(tick + 12);
  canceled.dispose();
  expect(canceled.detailsPending).toBe(false);
  chunk.dispose();
  expect(resources.batches.stats.active).toBe(0);
});
