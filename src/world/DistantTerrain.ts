import * as THREE from "three/webgpu";
import { attribute, renderGroup, uniform } from "three/tsl";
import { terrainMaterial } from "./SurfaceMaterials";
import { distantTerrainIndices, HORIZON_SPAN } from "./DistantTerrainData";
import { profiler } from "../profiling/PerformanceProfiler";
import { DistantVegetation } from "./DistantVegetation";
import { freezeWorldTransforms } from "./StaticWorldTransforms";
import { DistantTerrainBatches } from "./DistantTerrainBatches";
import type { StreamingBudget } from "../core/StreamingBudget";
import type {
  ChunkData,
  ChunkRequest,
  ChunkResponse,
  WorldConfig,
} from "./types";
interface Patch {
  x: number;
  z: number;
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  data: ChunkData;
  surfaceIndices: Uint32Array;
}
/** Independent horizon: bounded coarse heightfields, one worker, no gameplay entities. */
export class DistantTerrain {
  readonly vegetation: DistantVegetation;
  readonly patches = new Map<string, Patch>();
  readonly material = terrainMaterial();
  readonly batches: DistantTerrainBatches;
  private clock = uniform(0).setGroup(renderGroup);
  private worker: Worker;
  private queue: { x: number; z: number; key: string }[] = [];
  private ready: ChunkResponse[] = [];
  private wanted = new Set<string>();
  private covered = new Set<string>();
  private signature = "";
  private coverageRevision = -1;
  private epoch = 0;
  private nextId = 0;
  private retiring: string[] = [];
  private failures = 0;
  private running: ChunkRequest | null = null;
  generationMs = 0;
  readonly cacheStats = { hits: 0, misses: 0, readMs: 0 };
  surfaceRevision = 0;
  streamingBudget?: StreamingBudget;
  error = "";
  constructor(
    private scene: THREE.Scene,
    private config: WorldConfig,
  ) {
    this.batches = new DistantTerrainBatches(
      scene,
      config.chunkSize * HORIZON_SPAN,
      this.material,
    );
    this.batches.setEnabled(true);
    this.vegetation = new DistantVegetation(scene, config);
    this.material.alphaHash = true;
    this.material.opacityNode = this.clock
      .sub(attribute("streamBirth", "float"))
      .div(0.45)
      .clamp(0, 1);
    this.worker = this.createWorker();
  }
  get queued(): number {
    return this.queue.length + this.ready.length + Number(!!this.running);
  }
  get targetCount(): number {
    return this.wanted.size;
  }
  /** Only the landscape adjoining the detailed world gates entry, not the entire horizon. */
  startupProgress(position: THREE.Vector3): { loaded: number; total: number } {
    const size = this.config.chunkSize * HORIZON_SPAN;
    const radius = Math.min(
      1024,
      this.config.renderDistance * this.config.chunkSize,
    );
    let total = 0,
      loaded = 0;
    for (const key of this.wanted) {
      const [x, z] = key.split(",").map(Number);
      const dx = Math.max(
        x * size - position.x,
        0,
        position.x - (x + 1) * size,
      );
      const dz = Math.max(
        z * size - position.z,
        0,
        position.z - (z + 1) * size,
      );
      if (dx * dx + dz * dz > radius * radius) continue;
      total++;
      if (this.patches.has(key)) loaded++;
    }
    return { loaded, total };
  }
  private createWorker(): Worker {
    const worker = new Worker(
      new URL("../workers/distant-terrain.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.onmessage = (e: MessageEvent<ChunkResponse>) => {
      const r = e.data;
      if (!this.running || r.id !== this.running.id || r.epoch !== this.epoch)
        return;
      this.running = null;
      if (r.cacheHit !== undefined) {
        this.cacheStats[r.cacheHit ? "hits" : "misses"]++;
        this.cacheStats.readMs += r.cacheReadMs ?? 0;
        profiler.setCounter("horizon.cache.hits", this.cacheStats.hits);
        profiler.setCounter("horizon.cache.misses", this.cacheStats.misses);
      }
      if (r.error) this.error = r.error;
      else if (this.wanted.has(`${r.x},${r.z}`)) this.ready.push(r);
    };
    worker.onerror = () => {
      this.error = "Distant terrain worker failed";
      const failed = this.running;
      this.running = null;
      worker.terminate();
      if (this.failures++ < 2) {
        if (failed && this.wanted.has(`${failed.x},${failed.z}`))
          this.queue.unshift({
            x: failed.x,
            z: failed.z,
            key: `${failed.x},${failed.z}`,
          });
        this.worker = this.createWorker();
        this.error = "";
      }
    };
    return worker;
  }
  update(
    position: THREE.Vector3,
    coverage: Iterable<string>,
    revision: number,
  ): void {
    const streamingStart = performance.now();
    this.clock.value = performance.now() / 1000;
    if (revision !== this.coverageRevision) {
      this.coverageRevision = revision;
      const next = new Set(coverage),
        dirty = new Set<string>();
      const mark = (key: string) => {
        const [x, z] = key.split(",").map(Number);
        dirty.add(
          `${Math.floor(x / HORIZON_SPAN)},${Math.floor(z / HORIZON_SPAN)}`,
        );
      };
      for (const key of next) if (!this.covered.has(key)) mark(key);
      for (const key of this.covered) if (!next.has(key)) mark(key);
      this.covered = next;
      for (const key of dirty) {
        const patch = this.patches.get(key);
        if (patch) this.mask(patch);
      }
    }
    const size = this.config.chunkSize * HORIZON_SPAN,
      radius =
        Math.max(2, Math.min(64, this.config.renderDistance)) *
        this.config.chunkSize;
    const cx = Math.floor(position.x / (size / 2)),
      cz = Math.floor(position.z / (size / 2)),
      signature = `${cx},${cz}:${radius}`;
    if (signature !== this.signature) {
      this.signature = signature;
      this.wanted.clear();
      const x = (cx * size) / 2,
        z = (cz * size) / 2;
      for (
        let tz = Math.floor((z - radius - size) / size);
        tz <= Math.floor((z + radius + size) / size);
        tz++
      )
        for (
          let tx = Math.floor((x - radius - size) / size);
          tx <= Math.floor((x + radius + size) / size);
          tx++
        ) {
          const dx = Math.max(tx * size - x, 0, x - (tx + 1) * size),
            dz = Math.max(tz * size - z, 0, z - (tz + 1) * size);
          if (dx * dx + dz * dz > (radius + size / 2) ** 2) continue;
          this.wanted.add(`${tx},${tz}`);
        }
      this.queue = [];
      for (const key of this.wanted) {
        if (
          this.patches.has(key) ||
          this.ready.some((r) => `${r.x},${r.z}` === key) ||
          (this.running && `${this.running.x},${this.running.z}` === key)
        )
          continue;
        const [x, z] = key.split(",").map(Number);
        this.queue.push({ x, z, key });
      }
      this.queue.sort(
        (a, b) =>
          ((a.x + 0.5) * size - position.x) ** 2 +
          ((a.z + 0.5) * size - position.z) ** 2 -
          ((b.x + 0.5) * size - position.x) ** 2 -
          ((b.z + 0.5) * size - position.z) ** 2,
      );
      this.retiring = [...this.patches.keys()].filter(
        (key) => !this.wanted.has(key),
      );
    }
    // Bound attachment and retirement work; no synchronous world-wide rebuilding.
    const response =
      this.ready.length &&
      (!this.streamingBudget || this.streamingBudget.permit("horizon"))
        ? this.ready.shift()
        : undefined;
    if (response?.data && this.wanted.has(`${response.x},${response.z}`)) {
      this.generationMs = response.generationMs ?? 0;
      this.vegetation.stats.generationMs = response.forestGenerationMs ?? 0;
      const patch = this.createPatch(response.x, response.z, response.data);
      this.mask(patch);
      this.patches.set(`${patch.x},${patch.z}`, patch);
      this.batches.add(`${patch.x},${patch.z}`, patch.x, patch.z, patch.mesh);
      this.vegetation.attach(
        `${patch.x},${patch.z}`,
        patch.mesh.position.x,
        patch.mesh.position.z,
        response.data.forest,
      );
      // Mesh attributes own the transferred buffers; don't retain the worker's matrix copy.
      patch.data.forest = undefined;
    }
    for (let i = 0; i < 2; i++) {
      const key = this.retiring.pop();
      if (!key) break;
      const patch = this.patches.get(key);
      if (patch && !this.wanted.has(key)) {
        this.batches.remove(key);
        patch.mesh.removeFromParent();
        patch.geometry.dispose();
        this.patches.delete(key);
        this.surfaceRevision++;
        this.vegetation.remove(key);
      }
    }
    if (!this.running && this.ready.length < 2 && !this.error) {
      const job = this.queue.shift();
      if (job) {
        this.running = {
          cache:
            typeof location === "undefined" ||
            new URLSearchParams(location.search).get("terrainCache") !== "off",
          id: ++this.nextId,
          epoch: this.epoch,
          x: job.x,
          z: job.z,
          config: { ...this.config },
        };
        this.worker.postMessage(this.running);
      }
    }
    this.batches.flush();
    profiler.setCounter("horizon.sectors", this.batches.stats.sectors);
    profiler.setCounter("horizon.batchBytes", this.batches.stats.bytes);
    profiler.setCounter("horizon.batchUpdateMs", this.batches.stats.updateMs);
    profiler.setCounter("horizon.patches", this.patches.size);
    profiler.setCounter("horizon.queued", this.queued);
    profiler.setCounter("horizon.generationMs", this.generationMs);
    this.streamingBudget?.charge(streamingStart);
  }
  private createPatch(x: number, z: number, data: ChunkData): Patch {
    const base = data.positions.length / 3,
      positions = data.positions.slice(),
      normals = new Float32Array(positions.length),
      colors = new Float32Array(positions.length);
    positions.set(data.positions);
    normals.set(data.normals);
    colors.set(data.colors);
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(
      new THREE.BufferAttribute(new Uint32Array(32 * 32 * 6), 1),
    );
    for (const [name, array] of [
      ["position", positions],
      ["normal", normals],
      ["color", colors],
      ["biomeColor", colors],
    ] as const)
      geometry.setAttribute(name, new THREE.BufferAttribute(array, 3));
    geometry.setAttribute(
      "streamBirth",
      new THREE.BufferAttribute(
        new Float32Array(base).fill(this.clock.value),
        1,
      ),
    );
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.position.set(
      x * this.config.chunkSize * HORIZON_SPAN,
      0,
      z * this.config.chunkSize * HORIZON_SPAN,
    );
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.name = "Distant terrain heightfield";
    freezeWorldTransforms(mesh);
    return { x, z, mesh, geometry, data, surfaceIndices: data.indices };
  }
  private mask(patch: Patch): void {
    const indices = distantTerrainIndices(patch.x, patch.z, this.covered);
    patch.surfaceIndices = indices;
    this.surfaceRevision++;
    patch.geometry.index!.array.set(indices);
    patch.geometry.index!.needsUpdate = true;
    patch.geometry.setDrawRange(0, indices.length);
    patch.mesh.visible = indices.length > 0;
    this.batches.changed(`${patch.x},${patch.z}`);
  }
  applyAppearance(): void {
    this.material.wireframe = this.config.wireframe;
    this.vegetation.material.wireframe = this.config.wireframe;
  }
  /** Small aligned slice used only when a middle chunk replaces this heightfield. */
  transitionData(x: number, z: number): ChunkData | undefined {
    const patch = this.patches.get(
      `${Math.floor(x / HORIZON_SPAN)},${Math.floor(z / HORIZON_SPAN)}`,
    );
    if (!patch) return;
    const n = 32 / HORIZON_SPAN,
      positions = new Float32Array((n + 1) ** 2 * 3),
      size = this.config.chunkSize;
    const ox = (x - patch.x * HORIZON_SPAN) * n,
      oz = (z - patch.z * HORIZON_SPAN) * n;
    for (let z = 0; z <= n; z++)
      for (let x = 0; x <= n; x++)
        positions.set(
          [
            (x * size) / n,
            patch.data.positions[((oz + z) * 33 + ox + x) * 3 + 1],
            (z * size) / n,
          ],
          (z * (n + 1) + x) * 3,
        );
    return {
      positions,
      normals: new Float32Array(positions.length),
      colors: new Float32Array(positions.length),
      indices: new Uint32Array(),
      details: [],
    };
  }
  reset(): void {
    this.surfaceRevision++;
    this.batches.clear();
    this.vegetation.clear();
    this.epoch++;
    this.signature = "";
    this.coverageRevision = -1;
    this.running = null;
    this.ready = [];
    this.queue = [];
    this.retiring = [];
    this.error = "";
    this.failures = 0;
    this.worker.terminate();
    this.worker = this.createWorker();
    for (const patch of this.patches.values()) {
      patch.mesh.removeFromParent();
      patch.geometry.dispose();
    }
    this.patches.clear();
  }
  dispose(): void {
    this.batches.clear();
    this.vegetation.dispose();
    this.epoch++;
    this.running = null;
    this.ready = [];
    this.queue = [];
    this.retiring = [];
    this.worker.terminate();
    for (const patch of this.patches.values()) {
      patch.mesh.removeFromParent();
      patch.geometry.dispose();
    }
    this.patches.clear();
    this.material.dispose();
  }
}
