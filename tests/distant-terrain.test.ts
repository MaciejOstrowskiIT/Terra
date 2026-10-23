import { afterEach, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import {
  generateDistantTerrain,
  distantTerrainIndices,
  HORIZON_SEGMENTS,
  HORIZON_SPAN,
} from "../src/world/DistantTerrainData";
import { DistantTerrain } from "../src/world/DistantTerrain";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { ChunkManager } from "../src/world/ChunkManager";
import {
  defaultConfig,
  type ChunkRequest,
  type ChunkResponse,
} from "../src/world/types";
class WorkerStub {
  static all: WorkerStub[] = [];
  onmessage: ((e: MessageEvent<ChunkResponse>) => void) | null = null;
  onerror: (() => void) | null = null;
  request: ChunkRequest | null = null;
  terminated = false;
  constructor() {
    WorkerStub.all.push(this);
  }
  postMessage(request: ChunkRequest) {
    this.request = request;
  }
  terminate() {
    this.terminated = true;
  }
  complete(request = this.request!) {
    this.onmessage?.({
      data: {
        id: request.id,
        epoch: request.epoch,
        x: request.x,
        z: request.z,
        data: generateDistantTerrain(
          new TerrainGenerator(request.config),
          request.x,
          request.z,
        ),
        generationMs: 3,
      },
    } as MessageEvent<ChunkResponse>);
  }
}
const managers: { dispose(): void }[] = [];
afterEach(() => {
  for (const manager of managers.splice(0)) manager.dispose();
  vi.unstubAllGlobals();
});
function setup() {
  WorkerStub.all = [];
  vi.stubGlobal("Worker", WorkerStub);
  vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
  const scene = new THREE.Scene(),
    config = { ...defaultConfig, renderDistance: 32, vegetationDensity: 0 };
  const horizon = new DistantTerrain(scene, config);
  managers.push(horizon);
  return { horizon, scene, config, worker: WorkerStub.all[0] };
}
it.each([1, 2] as const)(
  "samples deterministic generator v%i heights without invoking full chunk generation",
  (version) => {
    const g = new TerrainGenerator({
      ...defaultConfig,
      generatorVersion: version,
      waterVersion: 5,
    });
    const full = vi.spyOn(g, "generateChunk");
    const a = generateDistantTerrain(g, -1, 0),
      b = generateDistantTerrain(g, -1, 0);
    expect(full).not.toHaveBeenCalled();
    expect(a).toEqual(b);
    expect(a.positions.length / 3).toBe((HORIZON_SEGMENTS + 1) ** 2);
    expect(a.details).toEqual([]);
    expect(a.waterPositions).toBeUndefined();
    expect(a.riverSprings).toBeUndefined();
    for (const i of [0, 100, 500, 1088]) {
      const o = i * 3;
      expect(a.positions[o + 1]).toBeCloseTo(
        g.height(
          -g.config.chunkSize * HORIZON_SPAN + a.positions[o],
          a.positions[o + 2],
        ),
        3,
      );
      expect(Math.hypot(...a.normals.slice(o, o + 3))).toBeCloseTo(1, 5);
    }
    const right = generateDistantTerrain(g, 0, 0);
    for (let z = 0; z <= 32; z++)
      expect(a.positions[(z * 33 + 32) * 3 + 1]).toBe(
        right.positions[z * 33 * 3 + 1],
      );
    const other = generateDistantTerrain(
      new TerrainGenerator({ ...g.config, seed: "different" }),
      -1,
      0,
    );
    expect(other.positions).not.toEqual(a.positions);
  },
);
it("cuts only covered base-chunk cells, handles negative coordinates and produces valid seam triangles", () => {
  const indices = distantTerrainIndices(-1, -1, new Set(["-1,-1"])),
    base = 33 * 33;
  expect(indices.length % 3).toBe(0);
  expect(Math.max(...indices)).toBeLessThan(base * 2);
  let surface = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const tri = indices.slice(i, i + 3);
    if ([...tri].some((v) => v >= base)) continue;
    surface++;
    const x = [...tri].reduce((s, v) => s + (v % 33), 0) / 3,
      z = [...tri].reduce((s, v) => s + Math.floor(v / 33), 0) / 3;
    expect(Math.floor(x / 4) === 7 && Math.floor(z / 4) === 7).toBe(false);
  }
  expect(surface).toBe((32 * 32 - 4 * 4) * 2);
  const full = new Set<string>();
  for (let z = -8; z < 0; z++)
    for (let x = -8; x < 0; x++) full.add(`${x},${z}`);
  expect(distantTerrainIndices(-1, -1, full)).toHaveLength(0);
});
it("bounds independent horizon work and refreshes only after substantial movement", () => {
  const { horizon, worker } = setup();
  const p = new THREE.Vector3();
  horizon.update(p, [], 0);
  expect(WorkerStub.all).toHaveLength(1);
  expect(horizon.targetCount).toBeLessThan(140);
  const target = horizon.targetCount,
    request = worker.request;
  horizon.update(new THREE.Vector3(100, 20, 100), [], 0);
  expect(worker.request).toBe(request);
  expect(horizon.targetCount).toBe(target);
  worker.complete();
  horizon.update(p, [], 0);
  expect(horizon.patches.size).toBe(1);
  const patch = [...horizon.patches.values()][0],
    index = patch.geometry.index;
  const covered = new Set<string>();
  for (let z = patch.z * 8; z < patch.z * 8 + 8; z++)
    for (let x = patch.x * 8; x < patch.x * 8 + 8; x++)
      covered.add(`${x},${z}`);
  horizon.update(p, covered, 1);
  expect(patch.mesh.visible).toBe(false);
  expect(patch.geometry.index).toBe(index);
  horizon.update(p, [], 2);
  expect(patch.mesh.visible).toBe(true);
  expect(patch.mesh.frustumCulled).toBe(true);
  expect(patch.mesh.matrixAutoUpdate).toBe(false);
  const dispose = vi.spyOn(patch.geometry, "dispose");
  horizon.reset();
  expect(dispose).toHaveBeenCalledOnce();
  expect(worker.terminated).toBe(true);
});
it("rejects obsolete worker responses after reset or fast travel", () => {
  const { horizon, worker } = setup(),
    p = new THREE.Vector3();
  horizon.update(p, [], 0);
  const old = worker.request!;
  horizon.reset();
  horizon.update(new THREE.Vector3(90000, 100, -90000), [], 1);
  worker.complete(old);
  horizon.update(new THREE.Vector3(90000, 100, -90000), [], 1);
  expect(horizon.patches.size).toBe(0);
  expect(horizon.queued).toBeLessThanOrEqual(horizon.targetCount + 1);
});
it("does not multiply gameplay chunks when increasing the horizon from 1 to 8 km", () => {
  WorkerStub.all = [];
  vi.stubGlobal("Worker", WorkerStub);
  vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
  const config = { ...defaultConfig, renderDistance: 8 };
  const chunks = new ChunkManager(new THREE.Scene(), config);
  managers.push(chunks);
  chunks.update(new THREE.Vector3());
  const count = chunks.targetCount;
  config.renderDistance = 64;
  chunks.update(new THREE.Vector3());
  expect(chunks.targetCount).toBe(count);
  expect(count).toBeLessThan(80);
});
it("keeps river middle LOD bounded while full generation retains its original mesh", () => {
  const g = new TerrainGenerator({ ...defaultConfig, waterVersion: 5 });
  const visual = g.generateChunk(6, 4, false, 8, true);
  expect(visual.positions.length / 3).toBe(81);
  expect(visual.riverSprings ?? []).toEqual([]);
  const full = g.generateChunk(6, 4, false, 8);
  expect(full.positions.length).toBeGreaterThanOrEqual(visual.positions.length);
});

it("keeps the complete client collision neighborhood even with a smaller visual-detail setting", () => {
  WorkerStub.all = [];
  vi.stubGlobal("Worker", WorkerStub);
  vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
  const config = {
    ...defaultConfig,
    renderDistance: 32,
    detailDistance: 2,
    simulationDistance: 256,
  };
  const chunks = new ChunkManager(new THREE.Scene(), config);
  managers.push(chunks);
  chunks.update(new THREE.Vector3());
  expect(
    chunks.diagnosticJobs.some((j) => j.key === "2,2" && j.level === "near"),
  ).toBe(true);
});
it("recovers a transient horizon worker failure without losing its active request", () => {
  const { horizon, worker } = setup();
  horizon.update(new THREE.Vector3(), [], 0);
  const request = worker.request!;
  worker.onerror?.();
  expect(worker.terminated).toBe(true);
  expect(WorkerStub.all).toHaveLength(2);
  horizon.update(new THREE.Vector3(), [], 0);
  const replacement = WorkerStub.all[1];
  expect(replacement.request).toMatchObject({ x: request.x, z: request.z });
  replacement.complete();
  horizon.update(new THREE.Vector3(), [], 0);
  expect(horizon.patches.size).toBe(1);
});
it("quantizes visual detail settings before scheduling world coordinates", () => {
  WorkerStub.all = [];
  vi.stubGlobal("Worker", WorkerStub);
  vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
  const chunks = new ChunkManager(new THREE.Scene(), {
    ...defaultConfig,
    detailDistance: 3.1,
  });
  managers.push(chunks);
  chunks.update(new THREE.Vector3());
  for (const job of chunks.diagnosticJobs)
    expect(job.key.split(",").map(Number).every(Number.isInteger)).toBe(true);
});
