import { freezeWorldTransforms } from "./StaticWorldTransforms";
import type { BuildingService } from "../building/BuildingService";
import { GrassExclusion } from "./GrassExclusion";
import * as THREE from "three/webgpu";
import { grassBladeGeometry } from "./GrassGeometry";
import { grassMaterial } from "./GrassMaterial";
import { VegetationBatchPool } from "./VegetationBatchPool";
import {
  GRASS_TILE_SIZE as SIZE,
  extractGrassTile,
  terrainGrassMask,
  type GrassTileInput,
  type GrassTileOutput,
} from "./GrassTileData";
import { isBlankSeed } from "./SandboxSeed";
import { profiler } from "../profiling/PerformanceProfiler";
import type { ChunkManager } from "./ChunkManager";
import type { ChunkData, WorldConfig } from "./types";
import type { StreamingBudget } from "../core/StreamingBudget";
interface Tile {
  x: number;
  z: number;
  data: ChunkData;
  output?: GrassTileOutput;
  mesh?: THREE.InstancedMesh;
  far: boolean;
  born?: number;
  requestId?: number;
  revealed?: boolean;
  entranceRevision?: string;
}
function revealProgress(tile: Tile, now: number): number {
  const t =
    tile.born === undefined
      ? 0
      : Math.min(1, Math.max(0, (now - tile.born) / 900));
  return t * t * (3 - 2 * t);
}
/** Visual tiles only. The server never uses camera-dependent foliage for simulation. */
export class GrassWorld {
  buildings?: BuildingService;
  private exclusion = new GrassExclusion();
  readonly stats = {
    tiles: 0,
    clumps: 0,
    queued: 0,
    generationMs: 0,
    uploadMs: 0,
    stale: 0,
  };
  private group = new THREE.Group();
  private tiles = new Map<string, Tile>();
  private masks = new WeakMap<
    ChunkData,
    { revision?: string; mask: Uint8Array }
  >();
  private worker?: Worker;
  private pending?: GrassTileInput;
  private ready?: GrassTileOutput;
  private epoch = 0;
  private id = 0;
  private nextScan = 0;
  private density = -1;
  private readonly pool = new VegetationBatchPool(32, 24, 16 * 1024 * 1024);
  private readonly near = grassBladeGeometry();
  private readonly shader = grassMaterial(this.exclusion);
  private disposed = false;
  private failures = 0;
  constructor(
    private scene: THREE.Scene,
    private config: WorldConfig,
    private chunks: ChunkManager,
    private budget: StreamingBudget,
  ) {
    scene.add(this.group);
  }
  private ensureWorker(): void {
    if (this.worker || this.disposed) return;
    this.worker = new Worker(
      new URL("../workers/grass.worker.ts", import.meta.url),
      { type: "module" },
    );
    this.worker.onmessage = (event: MessageEvent<GrassTileOutput>) => {
      const result = event.data;
      if (this.pending?.id !== result.id || result.epoch !== this.epoch) {
        this.stats.stale++;
        return;
      }
      this.pending = undefined;
      this.ready = result;
    };
    this.worker.onerror = () => {
      this.failures++;
      this.worker?.terminate();
      this.worker = undefined;
      this.pending = undefined;
      this.nextScan = 0;
    };
  }
  update(camera: THREE.Camera, surface = true): void {
    this.group.visible = surface;
    if (!surface) return;
    const enabled =
      this.config.grassEnabled !== false && !isBlankSeed(this.config.seed);
    const density = Math.max(0, Math.min(2, this.config.grassDensity ?? 1));
    const distance = Math.max(
      16,
      Math.min(96, this.config.grassDistance ?? 56),
    );
    this.shader.distance.value = distance;
    this.shader.wind.value = this.config.grassWind === false ? 0 : 1;
    if (!enabled || density === 0) {
      if (this.tiles.size || this.worker) this.reset();
      return;
    }
    const now = performance.now();
    if (now >= this.nextScan) {
      this.nextScan = now + 250;
      this.exclusion.update(camera.position, this.buildings);
      this.scan(camera.position, distance);
    }
    if (density !== this.density) {
      this.density = density;
      for (const tile of this.tiles.values()) this.setCount(tile);
    }
    if (this.ready && this.budget.permit("grass.upload")) {
      const started = performance.now(),
        result = this.ready;
      this.ready = undefined;
      const tile = this.tiles.get(result.key);
      if (tile && tile.requestId === result.id) {
        tile.output = result;
        tile.born = undefined;
        tile.revealed = false;
        this.install(tile);
        this.stats.generationMs = result.ms;
      } else this.stats.stale++;
      this.stats.uploadMs = performance.now() - started;
      this.budget.charge(started);
    }
    // Start after backend preparation makes the mesh visible, not at worker completion.
    // One uniform per tile; instance transforms and draw counts stay fixed.
    for (const tile of this.tiles.values())
      if (tile.mesh?.visible && !tile.revealed) {
        tile.born ??= now;
        const progress = revealProgress(tile, now);
        tile.mesh.userData.grassReveal = progress;
        if (progress === 1) tile.revealed = true;
      }
    if (!this.pending && !this.ready && this.budget.permit("grass.dispatch"))
      this.dispatch(camera.position);
    this.stats.tiles = this.tiles.size;
    this.stats.clumps = 0;
    this.stats.queued = this.pending ? 1 : 0;
    for (const tile of this.tiles.values()) {
      this.stats.clumps += tile.mesh?.count ?? 0;
      if (!tile.output) this.stats.queued++;
    }
    for (const [key, value] of Object.entries(this.stats))
      profiler.setCounter(`grass.${key}`, value);
  }
  private scan(position: THREE.Vector3, distance: number): void {
    for (const [key, tile] of this.tiles) {
      const chunk = this.chunks.chunks.get(
        `${Math.floor((tile.x * SIZE) / this.config.chunkSize)},${Math.floor((tile.z * SIZE) / this.config.chunkSize)}`,
      );
      const d = Math.hypot(
        (tile.x + 0.5) * SIZE - position.x,
        (tile.z + 0.5) * SIZE - position.z,
      );
      if (
        d > distance + SIZE * 1.5 ||
        chunk?.data !== tile.data ||
        tile.entranceRevision !== tile.data.entranceRevision
      ) {
        this.release(tile);
        this.tiles.delete(key);
        continue;
      }
      // Both swap points lie beyond the shader's 24–32 m detail fade.
      const far = tile.far ? d > 36 : d > 40;
      if (far !== tile.far) {
        tile.far = far;
        // Keep GPU buffers, object bindings and visibility. Replacing the mesh
        // would leave a bare patch while RenderPreparation compiles its replacement.
        tile.mesh?.geometry.setDrawRange(0, far ? 15 * 3 : 35 * 3);
      }
    }
    const r = Math.ceil(distance / SIZE),
      cx = Math.floor(position.x / SIZE),
      cz = Math.floor(position.z / SIZE);
    const wanted: { x: number; z: number; d: number }[] = [];
    for (let z = cz - r; z <= cz + r; z++)
      for (let x = cx - r; x <= cx + r; x++) {
        const d = Math.hypot(
          (x + 0.5) * SIZE - position.x,
          (z + 0.5) * SIZE - position.z,
        );
        if (d <= distance + SIZE * 0.5) wanted.push({ x, z, d });
      }
    wanted.sort((a, b) => a.d - b.d);
    const priority = new Set(wanted.slice(0, 128).map((p) => `${p.x},${p.z}`));
    let missing = 0;
    for (const key of priority) if (!this.tiles.has(key)) missing++;
    // Preserve the outer ring until every clump is beyond the shader fade.
    // Only reclaim it early if the hard tile budget actually needs that space.
    if (this.tiles.size + missing > 128) {
      const outer = [...this.tiles.entries()]
        .filter(([key]) => !priority.has(key))
        .sort((a, b) => {
          const distanceTo = (tile: Tile) =>
            Math.hypot(
              (tile.x + 0.5) * SIZE - position.x,
              (tile.z + 0.5) * SIZE - position.z,
            );
          return distanceTo(b[1]) - distanceTo(a[1]);
        });
      for (const [key, tile] of outer) {
        if (this.tiles.size + missing <= 128) break;
        this.release(tile);
        this.tiles.delete(key);
      }
    }
    for (const p of wanted) {
      if (this.tiles.size >= 128) break;
      const key = `${p.x},${p.z}`;
      if (this.tiles.has(key) || !priority.has(key)) continue;
      const chunk = this.chunks.chunks.get(
        `${Math.floor((p.x * SIZE) / this.config.chunkSize)},${Math.floor((p.z * SIZE) / this.config.chunkSize)}`,
      );
      if (!chunk?.data.grassCoverage || chunk.morph.active) continue;
      this.tiles.set(key, {
        x: p.x,
        z: p.z,
        data: chunk.data,
        entranceRevision: chunk.data.entranceRevision,
        far: p.d > 40,
      });
    }
  }
  private dispatch(position: THREE.Vector3): void {
    if (this.failures >= 2) return;
    let selected: Tile | undefined,
      best = Infinity;
    for (const tile of this.tiles.values())
      if (!tile.output) {
        const d = Math.hypot(
          (tile.x + 0.5) * SIZE - position.x,
          (tile.z + 0.5) * SIZE - position.z,
        );
        if (d < best) {
          best = d;
          selected = tile;
        }
      }
    if (!selected) return;
    const started = performance.now(),
      n =
        selected.data.gridResolution ??
        Math.round(Math.sqrt(selected.data.grassCoverage!.length)) - 1;
    let cached = this.masks.get(selected.data);
    if (!cached || cached.revision !== selected.data.entranceRevision) {
      cached = {
        revision: selected.data.entranceRevision,
        mask: terrainGrassMask(selected.data, n),
      };
      this.masks.set(selected.data, cached);
    }
    const patch = extractGrassTile(
      selected.data,
      this.config.chunkSize,
      Math.floor((selected.x * SIZE) / this.config.chunkSize),
      Math.floor((selected.z * SIZE) / this.config.chunkSize),
      selected.x,
      selected.z,
      cached.mask,
    );
    if (!patch) {
      this.tiles.delete(`${selected.x},${selected.z}`);
      this.nextScan = performance.now() + 1000;
      return;
    }
    this.ensureWorker();
    const job: GrassTileInput = {
      ...patch,
      id: ++this.id,
      epoch: this.epoch,
      key: `${selected.x},${selected.z}`,
      seed: this.config.seed,
      version: this.config.generatorVersion ?? 1,
      x: selected.x,
      z: selected.z,
    };
    selected.requestId = job.id;
    this.pending = job;
    this.worker!.postMessage(job, [job.grid.buffer, job.valid.buffer]);
    this.budget.charge(started);
  }
  private install(tile: Tile): void {
    const output = tile.output;
    if (!output?.matrices.length) return;
    const mesh = this.pool.acquire(
      this.near,
      this.shader.material,
      output.matrices.length / 16,
      () => {
        const geometry = this.near.clone();
        const capacity =
          2 **
          Math.ceil(Math.log2(Math.max(1024, output.matrices.length / 16)));
        geometry.setAttribute(
          "grassRoot",
          new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3),
        );
        geometry.setAttribute(
          "grassBasis",
          new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2),
        );
        return geometry;
      },
    );
    mesh.geometry.setDrawRange(0, tile.far ? 15 * 3 : 35 * 3);
    mesh.position.set(tile.x * SIZE, 0, tile.z * SIZE);
    mesh.updateMatrix();
    mesh.instanceMatrix.array.set(output.matrices);
    mesh.instanceColor!.array.set(output.colors);
    const roots = mesh.geometry.getAttribute(
      "grassRoot",
    ) as THREE.InstancedBufferAttribute;
    const basis = mesh.geometry.getAttribute(
      "grassBasis",
    ) as THREE.InstancedBufferAttribute;
    for (let i = 0; i < output.matrices.length / 16; i++) {
      roots.setXYZ(
        i,
        output.matrices[i * 16 + 12],
        output.matrices[i * 16 + 13],
        output.matrices[i * 16 + 14],
      );
      basis.setXY(i, output.matrices[i * 16], output.matrices[i * 16 + 8]);
    }
    roots.needsUpdate = true;
    basis.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += 0.4;
    mesh.name = "ground-grass";
    mesh.userData.grass = true;
    // Preserve reveal when swapping LOD; newly generated tiles start hidden.
    mesh.userData.grassReveal = tile.revealed
      ? 1
      : revealProgress(tile, performance.now());
    tile.mesh = mesh;
    this.setCount(tile);
    this.group.add(mesh);
    freezeWorldTransforms(mesh);
    this.chunks.prepareDecorations(mesh);
  }
  private setCount(tile: Tile): void {
    if (tile.mesh && tile.output) {
      tile.mesh.count = Math.floor(
        ((tile.output.matrices.length / 16) * this.density) / 2,
      );
    }
  }
  private release(tile: Tile): void {
    if (!tile.mesh) return;
    this.chunks.supersedeDecoration(tile.mesh);
    this.pool.release(tile.mesh);
    tile.mesh = undefined;
  }
  reset(): void {
    this.exclusion.invalidate();
    this.epoch++;
    this.failures = 0;
    this.worker?.terminate();
    this.worker = undefined;
    this.pending = undefined;
    this.ready = undefined;
    for (const tile of this.tiles.values()) this.release(tile);
    this.tiles.clear();
    this.masks = new WeakMap();
    this.nextScan = 0;
    this.stats.tiles = this.stats.clumps = this.stats.queued = 0;
    profiler.setCounter("grass.tiles", 0);
    profiler.setCounter("grass.clumps", 0);
    profiler.setCounter("grass.queued", 0);
  }
  dispose(): void {
    this.disposed = true;
    this.reset();
    this.pool.dispose();
    this.near.dispose();
    this.shader.material.dispose();
    this.exclusion.dispose();
    this.group.removeFromParent();
  }
}
