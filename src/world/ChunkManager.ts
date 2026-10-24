import { StartupView } from "./StartupView";
import { terrainMaterial, inlandWaterMaterial } from "./SurfaceMaterials";
import { profiler } from "../profiling/PerformanceProfiler";
import { attribute } from "three/tsl";
import type { Detail } from "./types";
import type { RiverSpring } from "./RiverSprings";
import * as THREE from "three/webgpu";
import { DetailResources, TerrainChunk } from "./TerrainChunk";
import { DistantTerrainChunk } from "./TerrainGeometry";
import { RegionalVegetationBatches } from "./RegionalVegetationBatches";
import type { StreamingBudget } from "../core/StreamingBudget";
import type {
  ChunkData,
  ChunkRequest,
  ChunkResponse,
  WorldConfig,
} from "./types";

type DetailLevel = "near" | "far";
type Job = {
  x: number;
  z: number;
  key: string;
  level: DetailLevel;
  priority: number;
};
interface Slot {
  worker: Worker;
  job: ChunkRequest | null;
}
const token = (key: string, level: DetailLevel) => `${level}:${key}`;
export class ChunkManager {
  readonly regional: RegionalVegetationBatches;
  startupLoading = false;
  private startupView = new StartupView(128, 512);
  private viewDirection = new THREE.Vector3();
  private startupPosition = new THREE.Vector3();
  setView(camera: THREE.Camera): void {
    const view = this.startupView,
      focus = this.pinnedPosition ?? camera.position;
    view.x = focus.x;
    view.z = focus.z;
    view.size = this.config.chunkSize;
    view.reach =
      Math.min(6, Math.round(this.config.detailDistance ?? 3) + 1) * view.size;
    view.collisionRadius =
      (this.config.simulationDistance ?? 160) > 192 ? 2 : 1;
    camera.getWorldDirection(this.viewDirection);
    const length = Math.hypot(this.viewDirection.x, this.viewDirection.z);
    if (length > 0.05) {
      view.forwardX = this.viewDirection.x / length;
      view.forwardZ = this.viewDirection.z / length;
    }
    const perspective = camera as THREE.PerspectiveCamera;
    if (perspective.isPerspectiveCamera)
      view.halfAngle = Math.min(
        1.4,
        Math.atan(
          Math.tan((perspective.fov * Math.PI) / 360) * perspective.aspect,
        ) + 0.2,
      );
  }
  isStartupArea = (x: number, z: number, span = 1): boolean =>
    this.startupView.contains(x, z, span);
  isStartupMesh = (mesh: THREE.InstancedMesh): boolean => {
    mesh.getWorldPosition(this.startupPosition);
    return this.isStartupArea(
      Math.floor(this.startupPosition.x / this.config.chunkSize),
      Math.floor(this.startupPosition.z / this.config.chunkSize),
      Number(mesh.userData.regionalSpan ?? 1),
    );
  };
  get startupPending(): number {
    let morphs = 0;
    for (const [key, chunk] of [...this.chunks, ...this.distantChunks]) {
      const [x, z] = key.split(",").map(Number);
      if (chunk.morph.active && this.isStartupArea(x, z)) morphs++;
    }
    return (
      morphs + this.regional.pendingFor((x, z) => this.isStartupArea(x, z, 2))
    );
  }
  /** Soft CPU budget; an indivisible terrain/collider call can exceed it. */
  workBudgetMs = 3;
  streamingBudget?: StreamingBudget;
  private detailQueue = new Map<TerrainChunk, { x: number; z: number }>();
  private refreshQueue = new Set<string>();
  /** Only full-detail chunks enter gameplay targeting and the physics adapter. */
  readonly chunks = new Map<string, TerrainChunk>();
  readonly distantChunks = new Map<string, DistantTerrainChunk>();
  readonly material = terrainMaterial();
  readonly waterMaterial = inlandWaterMaterial();
  private biomeMaterial = new THREE.MeshBasicNodeMaterial();
  private nearMaterial = new THREE.MeshBasicNodeMaterial({ color: "#bfad6c" });
  private farMaterial = new THREE.MeshBasicNodeMaterial({ color: "#668d9d" });
  prepareData: (data: ChunkData, x: number, z: number) => void = () => {};
  previousTerrain: (x: number, z: number) => ChunkData | undefined = () =>
    undefined;
  generationMs = 0;
  readonly cacheStats = { hits: 0, misses: 0, readMs: 0 };
  revision = 0;
  filterDetail: (detail: Detail, x: number, z: number) => boolean = () => true;
  prepareDetails: (details: Detail[], x: number, z: number) => Detail[] = (
    details,
  ) => details;
  private originalDetails = new WeakMap<ChunkData, Detail[]>();
  private originalSprings = new WeakMap<ChunkData, RiverSpring[]>();
  filterSpring: (spring: RiverSpring) => boolean = () => true;
  private resources = new DetailResources();
  private slots: Slot[] = [];
  private wanted = new Map<string, DetailLevel>();
  private queue: Job[] = [];
  private pending = new Set<string>();
  private ready = new Map<string, ChunkResponse>();
  private epoch = 0;
  private nextId = 0;
  private center = "";
  private activeMorphs = 0;
  private retiring = new Set<string>();
  private workerRestarts = 0;
  private disposed = false;
  pinnedPosition: THREE.Vector3 | null = null;
  isFoodRemoved: (id: string) => boolean = () => false;
  isResourceRemoved: (id: string) => boolean = () => false;
  get detailResources(): DetailResources {
    return this.resources;
  }
  onAdded: (key: string, data: ChunkData, x: number, z: number) => void =
    () => {};
  onRemoved: (key: string) => void = () => {};
  prepareDecorations: (root: THREE.Object3D) => void = () => {};
  supersedeDecoration: (mesh: THREE.InstancedMesh) => void = () => {};
  prepareGeometry: (
    geometry: THREE.BufferGeometry,
    data: ChunkData,
    x: number,
    z: number,
  ) => void = () => {};
  lastError = "";
  constructor(
    private scene: THREE.Scene,
    private config: WorldConfig,
  ) {
    this.regional = new RegionalVegetationBatches(
      scene,
      config.chunkSize,
      (root) => this.prepareDecorations(root),
      (mesh) => this.supersedeDecoration(mesh),
    );
    this.biomeMaterial.colorNode = attribute("biomeColor", "vec3");
    this.resources.updateFade(
      Math.max(64, ((config.detailDistance ?? 3) - 1) * config.chunkSize),
      config.generatorVersion === 2,
    );
    this.startWorkers();
  }
  private startWorkers(): void {
    const concurrency = Math.min(
      2,
      Math.max(1, (navigator.hardwareConcurrency || 4) - 2),
    );
    for (let i = 0; i < concurrency; i++) this.createSlot();
  }
  private createSlot(): void {
    const worker = new Worker(
        new URL("../workers/terrain.worker.ts", import.meta.url),
        { type: "module" },
      ),
      slot: Slot = { worker, job: null };
    worker.onmessage = (event: MessageEvent<ChunkResponse>) => {
      const response = event.data,
        job = slot.job;
      if (!job || response.id !== job.id) {
        profiler.count("terrain.stale");
        return;
      }
      slot.job = null;
      if (response.cacheHit !== undefined) {
        this.cacheStats[response.cacheHit ? "hits" : "misses"]++;
        this.cacheStats.readMs += response.cacheReadMs ?? 0;
        profiler.setCounter("terrain.cache.hits", this.cacheStats.hits);
        profiler.setCounter("terrain.cache.misses", this.cacheStats.misses);
        profiler.setCounter("terrain.cache.readMs", response.cacheReadMs ?? 0);
      }
      profiler.completeTask(
        "terrain",
        response.id,
        `${response.x},${response.z}`,
        response.generationMs,
        response.epoch !== this.epoch ||
          this.wanted.get(`${response.x},${response.z}`) !==
            (job.detailLevel ?? "near"),
      );
      const key = `${response.x},${response.z}`,
        level = job.detailLevel ?? "near",
        id = token(key, level);
      response.detailLevel = level;
      if (response.epoch === this.epoch) {
        if (response.error) {
          this.lastError = response.error;
          profiler.count("terrain.failures");
          profiler.event(response.error, "error");
        }
        if (
          response.data &&
          this.wanted.get(key) === level &&
          !this.hasLevel(key, level)
        )
          this.ready.set(id, response);
        else this.pending.delete(id);
      }
      this.dispatch();
    };
    worker.onerror = (event) => {
      profiler.count("terrain.failures");
      if (slot.job) profiler.cancelTask("terrain", slot.job.id);
      this.lastError = event.message || "Terrain worker failed";
      if (slot.job?.epoch === this.epoch)
        this.pending.delete(
          token(`${slot.job.x},${slot.job.z}`, slot.job.detailLevel ?? "near"),
        );
      const failed = slot.job;
      slot.job = null;
      worker.terminate();
      this.slots = this.slots.filter((s) => s !== slot);
      if (!this.disposed && this.workerRestarts++ < 2) {
        this.lastError = "";
        if (
          failed &&
          failed.epoch === this.epoch &&
          this.wanted.get(`${failed.x},${failed.z}`) ===
            (failed.detailLevel ?? "near")
        )
          this.queue.unshift({
            x: failed.x,
            z: failed.z,
            key: `${failed.x},${failed.z}`,
            level: failed.detailLevel ?? "near",
            priority: -100000,
          });
        this.createSlot();
        this.dispatch();
      }
    };
    this.slots.push(slot);
  }
  private hasLevel(key: string, level: DetailLevel): boolean {
    return level === "near"
      ? this.chunks.has(key)
      : this.distantChunks.has(key);
  }
  get queued(): number {
    return (
      this.queue.length +
      this.ready.size +
      this.detailQueue.size +
      this.refreshQueue.size +
      this.regional.pending +
      this.slots.filter((s) => s.job).length
    );
  }
  get targetCount(): number {
    return this.wanted.size;
  }
  get morphing(): number {
    return this.activeMorphs;
  }
  get startupProgress(): { loaded: number; total: number } {
    let loaded = 0;
    let total = 0;
    for (const [key, level] of this.wanted) {
      const [x, z] = key.split(",").map(Number);
      if (!this.isStartupArea(x, z)) continue;
      total++;
      if (
        level === "far"
          ? this.distantChunks.has(key)
          : this.chunks.has(key) && !this.chunks.get(key)!.detailsPending
      )
        loaded++;
    }
    return { loaded, total };
  }
  get loadedCount(): number {
    return this.chunks.size + this.distantChunks.size;
  }
  get diagnostics() {
    return {
      workers: this.slots.length,
      running: this.slots.filter((s) => s.job).length,
      queued: this.queue.length,
      ready: this.ready.size,
      pending: this.pending.size,
      error: this.lastError,
    };
  }
  get diagnosticJobs() {
    return [
      ...this.queue.map((j) => ({
        key: j.key,
        level: j.level,
        state: "queued",
      })),
      ...this.slots.flatMap((s) =>
        s.job
          ? [
              {
                key: `${s.job.x},${s.job.z}`,
                level: s.job.detailLevel ?? "near",
                state: "running",
              },
            ]
          : [],
      ),
      ...[...this.ready.values()].map((r) => ({
        key: `${r.x},${r.z}`,
        level: r.detailLevel ?? "near",
        state: "ready",
      })),
    ];
  }
  update(position: THREE.Vector3): void {
    this.resources.updateFade(
      Math.max(
        64,
        ((this.config.detailDistance ?? 3) - 1) *
          this.config.chunkSize *
          (this.config.objectDetail ?? 1),
      ),
      this.config.generatorVersion === 2,
    );
    let morphs = 0;
    const collisionRadius =
      (this.config.simulationDistance ?? 160) > 192 ? 2 : 1;
    const focus = this.pinnedPosition ?? position;
    this.startupView.x = focus.x;
    this.startupView.z = focus.z;
    this.startupView.size = this.config.chunkSize;
    this.startupView.reach =
      Math.min(6, Math.round(this.config.detailDistance ?? 3) + 1) *
      this.config.chunkSize;
    this.startupView.collisionRadius = collisionRadius;
    for (const chunk of this.chunks.values())
      if (chunk.morph.active) {
        const force =
          Math.abs(
            Math.floor(chunk.group.position.x / this.config.chunkSize) -
              Math.floor(focus.x / this.config.chunkSize),
          ) <= collisionRadius &&
          Math.abs(
            Math.floor(chunk.group.position.z / this.config.chunkSize) -
              Math.floor(focus.z / this.config.chunkSize),
          ) <= collisionRadius;
        chunk.morph.update(force);
        morphs++;
      }
    for (const chunk of this.distantChunks.values())
      if (chunk.morph.active) {
        chunk.morph.update();
        morphs++;
      }
    this.activeMorphs = morphs;
    const size = this.config.chunkSize,
      cx = Math.floor(position.x / size),
      cz = Math.floor(position.z / size);
    const px = this.pinnedPosition
        ? Math.floor(this.pinnedPosition.x / size)
        : cx,
      pz = this.pinnedPosition ? Math.floor(this.pinnedPosition.z / size) : cz;
    const radius = Math.max(
        2,
        Math.min(
          Math.min(6, Math.round(this.config.detailDistance ?? 3) + 1),
          Math.round(this.config.renderDistance),
        ),
      ),
      detail = Math.min(
        radius,
        Math.max(2, Math.round(this.config.detailDistance ?? 3)),
      );
    const physicalRadius =
      (this.config.simulationDistance ?? 160) > 192 ? 2 : 1;
    const heading = this.startupLoading
      ? Math.round(
          (Math.atan2(this.startupView.forwardX, this.startupView.forwardZ) *
            8) /
            Math.PI,
        )
      : "off";
    const center = `${heading}:${cx},${cz}:${radius}:${detail}:${physicalRadius}:${this.pinnedPosition ? `${px},${pz}` : ""}`;
    if (center === this.center) {
      this.attachNext(position);
      return;
    }
    this.center = center;
    const previous = new Map(this.wanted);
    this.wanted.clear();
    for (let dz = -radius; dz <= radius; dz++)
      for (let dx = -radius; dx <= radius; dx++) {
        const distance = dx * dx + dz * dz;
        if (distance > radius * radius + 1) continue;
        this.wanted.set(
          `${cx + dx},${cz + dz}`,
          distance <=
            (previous.get(`${cx + dx},${cz + dz}`) === "near"
              ? (detail + 0.6) ** 2
              : detail * detail) +
              1
            ? "near"
            : "far",
        );
      }
    // Camera-following clients and debug flight both retain the complete collision neighborhood.
    for (let dz = -physicalRadius; dz <= physicalRadius; dz++)
      for (let dx = -physicalRadius; dx <= physicalRadius; dx++)
        this.wanted.set(`${px + dx},${pz + dz}`, "near");
    for (const key of this.chunks.keys())
      if (!this.wanted.has(key)) this.retiring.add(key);
    for (const key of this.distantChunks.keys())
      if (!this.wanted.has(key)) this.retiring.add(key);
    for (const [id, response] of this.ready)
      if (
        this.wanted.get(`${response.x},${response.z}`) !== response.detailLevel
      ) {
        this.ready.delete(id);
        this.pending.delete(id);
      }
    const jobs: Job[] = [];
    for (const [key, level] of this.wanted) {
      if (this.hasLevel(key, level) || this.pending.has(token(key, level)))
        continue;
      const [x, z] = key.split(",").map(Number),
        pinned =
          this.pinnedPosition && Math.abs(x - px) <= 1 && Math.abs(z - pz) <= 1;
      jobs.push({
        x,
        z,
        key,
        level,
        priority: this.startupLoading
          ? this.startupView.priority(x, z, level === "near")
          : (pinned ? -100000 : level === "near" ? 0 : 100000) +
            (x - cx) ** 2 +
            (z - cz) ** 2,
      });
    }
    // Replace the queue on movement; old distant requests cannot delay newly required solid ground.
    this.queue = jobs.sort((a, b) => a.priority - b.priority);
    if (profiler.enabled)
      profiler.reconcileQueue(
        "terrain",
        this.queue.map((j) => j.key),
      );
    if (
      this.queue.some((j) => j.priority < 0) &&
      this.slots.every((s) => s.job)
    ) {
      const stale = this.slots.find((s) => s.job?.detailLevel === "far");
      if (stale) {
        const job = stale.job!;
        profiler.cancelTask("terrain", job.id);
        this.pending.delete(token(`${job.x},${job.z}`, "far"));
        stale.worker.terminate();
        this.slots = this.slots.filter((s) => s !== stale);
        this.createSlot();
      }
    }
    this.dispatch();
    this.attachNext(position);
  }
  private attachNext(position: THREE.Vector3): void {
    const retirementStarted = performance.now();
    const deadline =
      this.streamingBudget?.deadline(this.workBudgetMs) ??
      retirementStarted + this.workBudgetMs;
    let didAttach = false;
    let retired = 0;
    for (const key of this.retiring) {
      this.retiring.delete(key);
      if (this.wanted.has(key)) continue;
      const full = this.chunks.get(key),
        far = this.distantChunks.get(key);
      if (full) {
        this.onRemoved(key);
        full.dispose();
        this.chunks.delete(key);
      }
      if (far) {
        far.dispose();
        this.distantChunks.delete(key);
      }
      this.revision++;
      profiler.count("terrain.unloaded");
      if (++retired >= 2 || performance.now() - retirementStarted > 2) break;
    }
    let next: [string, ChunkResponse] | undefined,
      priority = Infinity;
    for (const entry of this.ready) {
      const r = entry[1],
        focus = this.pinnedPosition ?? position;
      const pinned =
        Math.abs(r.x * this.config.chunkSize - focus.x) <
          this.config.chunkSize * 1.5 &&
        Math.abs(r.z * this.config.chunkSize - focus.z) <
          this.config.chunkSize * 1.5;
      const score = this.startupLoading
        ? this.startupView.priority(r.x, r.z, r.detailLevel !== "far")
        : (r.detailLevel === "near" ? (pinned ? -100000 : 0) : 100000) +
          Math.hypot(
            r.x * this.config.chunkSize - position.x,
            r.z * this.config.chunkSize - position.z,
          );
      if (score < priority) {
        priority = score;
        next = entry;
      }
    }
    // One CPU mesh construction/GPU upload per frame, with near terrain ahead of the horizon.
    const focus = this.pinnedPosition ?? position,
      physicalRadius = (this.config.simulationDistance ?? 160) > 192 ? 2 : 1;
    const urgent =
      next &&
      next[1].detailLevel === "near" &&
      Math.abs(next[1].x - Math.floor(focus.x / this.config.chunkSize)) <=
        physicalRadius &&
      Math.abs(next[1].z - Math.floor(focus.z / this.config.chunkSize)) <=
        physicalRadius;
    if (next && (performance.now() < deadline || urgent)) {
      didAttach = true;
      const [id, response] = next,
        key = `${response.x},${response.z}`,
        level = response.detailLevel ?? "near";
      this.ready.delete(id);
      this.pending.delete(id);
      if (
        response.epoch === this.epoch &&
        this.wanted.get(key) === level &&
        response.data
      ) {
        this.generationMs = response.generationMs ?? 0;
        profiler.setCounter(
          "water.generationMs",
          response.waterGenerationMs ?? 0,
        );
        if (level === "near") {
          this.prepareData(response.data, response.x, response.z);
          this.prepareSprings(response.data);
          this.updateDetails(response.data, response.x, response.z);
          const chunk = profiler.measure(
            "chunks.mesh.create",
            () =>
              new TerrainChunk(
                response.data!,
                response.x,
                response.z,
                this.config.chunkSize,
                this.material,
                this.resources,
                this.config.seed,
                this.isResourceRemoved,
                this.isFoodRemoved,
                this.config.generatorVersion ?? 1,
                this.waterMaterial,
                true,
              ),
          );
          this.prepareGeometry(
            chunk.terrainMesh.geometry,
            response.data,
            response.x,
            response.z,
          );
          const old = this.distantChunks.get(key),
            focus = this.pinnedPosition ?? position,
            size = this.config.chunkSize;
          const physical =
            Math.abs(response.x - Math.floor(focus.x / size)) <=
              ((this.config.simulationDistance ?? 160) > 192 ? 2 : 1) &&
            Math.abs(response.z - Math.floor(focus.z / size)) <=
              ((this.config.simulationDistance ?? 160) > 192 ? 2 : 1);
          if (old && !physical && this.activeMorphs < 4) {
            chunk.morph.begin(old.data, response.data, size);
            this.activeMorphs++;
          }
          this.chunks.set(key, chunk);
          this.scene.add(chunk.group);
          this.onAdded(key, response.data, response.x, response.z);
          this.detailQueue.set(chunk, { x: response.x, z: response.z });
          this.distantChunks.get(key)?.dispose();
          this.distantChunks.delete(key);
        } else {
          this.prepareData(response.data, response.x, response.z);
          this.prepareSprings(response.data);
          const chunk = profiler.measure(
            "chunks.mesh.create",
            () =>
              new DistantTerrainChunk(
                response.data!,
                response.x,
                response.z,
                this.config.chunkSize,
                this.material,
                this.waterMaterial,
              ),
          );
          this.prepareGeometry(
            chunk.mesh.geometry,
            response.data,
            response.x,
            response.z,
          );
          this.distantChunks.set(key, chunk);
          this.scene.add(chunk.mesh);
          const full = this.chunks.get(key);
          if (!full && this.activeMorphs < 4) {
            const previous = this.previousTerrain(response.x, response.z);
            if (previous) {
              chunk.morph.begin(previous, response.data, this.config.chunkSize);
              this.activeMorphs++;
            }
          }
          if (full) {
            if (this.activeMorphs < 4) {
              chunk.morph.begin(
                full.data,
                response.data,
                this.config.chunkSize,
              );
              this.activeMorphs++;
            }
            this.onRemoved(key);
            full.dispose();
            this.chunks.delete(key);
          }
        }
      }
    }
    if (didAttach) {
      this.revision++;
      this.applyAppearance();
    }
    if (this.refreshQueue.size && performance.now() < deadline) {
      const key = this.refreshQueue.values().next().value!;
      this.refreshQueue.delete(key);
      this.refreshDetailsNow(new Set([key]));
      this.revision++;
    }
    for (const [chunk, at] of this.detailQueue) {
      if (this.chunks.get(`${at.x},${at.z}`) !== chunk) {
        this.detailQueue.delete(chunk);
        continue;
      }
      if (performance.now() >= deadline) break;
      chunk.advanceDetails(deadline);
      if (!chunk.detailsPending) {
        this.detailQueue.delete(chunk);
        this.regional.add(chunk, at.x, at.z);
        this.prepareDecorations(chunk.group);
      }
    }
    this.regional.update(deadline);
    profiler.setCounter(
      "streaming.cpuMs",
      performance.now() - retirementStarted,
    );
    profiler.setCounter("streaming.detailJobs", this.detailQueue.size);
    profiler.setCounter("streaming.refreshJobs", this.refreshQueue.size);
    profiler.setCounter("streaming.budgetMs", this.workBudgetMs);
    this.streamingBudget?.charge(retirementStarted);
    this.dispatch();
  }
  applyAppearance(): void {
    const near = this.config.lodView
        ? this.nearMaterial
        : this.config.biomeView
          ? this.biomeMaterial
          : this.material,
      far = this.config.lodView ? this.farMaterial : near;
    for (const material of [
      this.material,
      this.biomeMaterial,
      this.nearMaterial,
      this.farMaterial,
    ])
      material.wireframe = this.config.wireframe;
    for (const chunk of this.chunks.values()) chunk.terrainMesh.material = near;
    for (const chunk of this.distantChunks.values()) chunk.mesh.material = far;
  }
  refreshDetails(keys: ReadonlySet<string>): void {
    for (const key of keys)
      if (this.chunks.has(key)) this.refreshQueue.add(key);
  }
  private refreshDetailsNow(keys: ReadonlySet<string>): void {
    for (const key of keys) {
      const old = this.chunks.get(key);
      if (!old) continue;
      const [x, z] = key.split(",").map(Number),
        data = old.data;
      this.updateDetails(data, x, z);
      this.prepareSprings(data);
      this.onRemoved(key);
      old.dispose();
      const chunk = new TerrainChunk(
        data,
        x,
        z,
        this.config.chunkSize,
        this.material,
        this.resources,
        this.config.seed,
        this.isResourceRemoved,
        this.isFoodRemoved,
        this.config.generatorVersion ?? 1,
        this.waterMaterial,
        true,
      );
      this.prepareGeometry(chunk.terrainMesh.geometry, data, x, z);
      this.chunks.set(key, chunk);
      this.scene.add(chunk.group);
      this.onAdded(key, data, x, z);
      this.detailQueue.set(chunk, { x, z });
    }
    this.applyAppearance();
  }
  private updateDetails(data: ChunkData, x: number, z: number): void {
    let source = this.originalDetails.get(data);
    if (!source) {
      source = data.details.map((d) => ({ ...d }));
      this.originalDetails.set(data, source);
    }
    data.details = this.prepareDetails(
      source.map((d) => ({ ...d })),
      x,
      z,
    ).filter((d) => this.filterDetail(d, x, z));
  }
  private prepareSprings(data: ChunkData): void {
    if (!data.riverSprings) return;
    let source = this.originalSprings.get(data);
    if (!source) {
      source = data.riverSprings;
      this.originalSprings.set(data, source);
    }
    data.riverSprings = source.filter((s) => this.filterSpring(s));
  }
  private dispatch(): void {
    if (this.ready.size >= 4) return;
    for (const slot of this.slots) {
      if (slot.job) continue;
      const next = this.queue.shift();
      if (!next) break;
      // A stale response or completed replacement may have made this queued job redundant.
      if (
        this.wanted.get(next.key) !== next.level ||
        this.hasLevel(next.key, next.level)
      ) {
        continue;
      }
      this.pending.add(token(next.key, next.level));
      const config = { ...this.config },
        segments =
          next.level === "far"
            ? Math.min(16, this.config.resolution)
            : this.config.resolution;
      slot.job = {
        cache:
          typeof location === "undefined" ||
          new URLSearchParams(location.search).get("terrainCache") !== "off",
        id: ++this.nextId,
        epoch: this.epoch,
        x: next.x,
        z: next.z,
        detailLevel: next.level,
        segments,
        config,
      };
      profiler.startTask("terrain", slot.job.id, next.key);
      profiler.count("terrain.dispatched");
      slot.worker.postMessage(slot.job);
    }
  }
  reset(): void {
    this.startupLoading = true;
    this.detailQueue.clear();
    this.refreshQueue.clear();
    this.revision++;
    this.retiring.clear();
    profiler.clearTasks("terrain");
    this.epoch++;
    this.center = "";
    this.queue = [];
    this.pending.clear();
    this.ready.clear();
    this.wanted.clear();
    this.lastError = "";
    this.workerRestarts = 0;
    for (const [key, chunk] of this.chunks) {
      this.onRemoved(key);
      chunk.dispose();
    }
    this.chunks.clear();
    for (const chunk of this.distantChunks.values()) chunk.dispose();
    this.distantChunks.clear();
    this.regional.clear();
    for (const slot of this.slots) slot.worker.terminate();
    this.slots = [];
    this.startWorkers();
  }
  dispose(): void {
    this.detailQueue.clear();
    this.refreshQueue.clear();
    profiler.clearTasks("terrain");
    this.disposed = true;
    for (const slot of this.slots) slot.worker.terminate();
    for (const [key, chunk] of this.chunks) {
      this.onRemoved(key);
      chunk.dispose();
    }
    this.chunks.clear();
    for (const chunk of this.distantChunks.values()) chunk.dispose();
    this.distantChunks.clear();
    this.queue = [];
    this.ready.clear();
    this.pending.clear();
    this.material.dispose();
    this.waterMaterial.dispose();
    this.biomeMaterial.dispose();
    this.nearMaterial.dispose();
    this.farMaterial.dispose();
    this.regional.dispose();
    this.resources.dispose();
  }
}
