import * as THREE from "three/webgpu";
import RAPIER from "@dimforge/rapier3d-compat";
import type { InputManager } from "../core/InputManager";
import type { World } from "../world/World";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
import type { PlayerController } from "../player/PlayerController";
import type { AnimalWorld } from "../wildlife/AnimalWorld";
import { AnimalAIController } from "../wildlife/AnimalAIController";
import type { WeatherManager } from "../weather/WeatherManager";
import type { UndergroundWorldManager } from "../underground/UndergroundWorldManager";
import type { BuildingWorld } from "../building/BuildingWorld";
import {
  IndexedDBMutationRepository,
  type WorldMutationStore,
} from "../persistence/WorldMutationStore";
import { profiler } from "./PerformanceProfiler";
import { Instrumentation } from "./Instrumentation";
import { SceneInspector } from "./SceneInspector";
import { RendererMetricsCollector } from "./RendererMetrics";
import { RendererDiagnostics } from "./RendererDiagnostics";
import { IsolationController } from "./IsolationController";
import {
  PerformanceComparison,
  type ComparisonSample,
} from "./PerformanceComparison";
import { PerformanceRecorder } from "./PerformanceRecorder";
import type { PerformanceDevToolsUI } from "./PerformanceDevToolsUI";
import { RingBuffer } from "./RingBuffer";
import { ChunkDebugView } from "./ChunkDebugView";
import { TerrainGenerator } from "../world/TerrainGenerator";
import { profileObject } from "./ProfileTags";
import { modSession } from "../mods/ModSession";

export interface ProfilerBindings {
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  input: InputManager;
  world: World;
  physics: PhysicsWorld;
  terrainPhysics: TerrainPhysicsManager;
  player: PlayerController;
  animals: AnimalWorld;
  weather: WeatherManager;
  underground: UndergroundWorldManager;
  buildings: BuildingWorld;
  store: WorldMutationStore;
  physicsDebug: { enabled: boolean };
  overlay?: { open(): boolean; close(): void };
  zones: { target: object; method: string; name: string }[];
  preparation?: {
    pending: number;
    failures: number;
    enabled: boolean;
    stats?: { compiled: number; reused: number };
  };
}
export class EngineProfiler {
  readonly rendererDiagnostics: RendererDiagnostics;
  readonly core = profiler;
  readonly inspector: SceneInspector;
  readonly render: RendererMetricsCollector;
  readonly isolation: IsolationController;
  readonly comparison = new PerformanceComparison();
  readonly recorder: PerformanceRecorder;
  readonly chunkView: ChunkDebugView;
  ui?: PerformanceDevToolsUI;
  private uiLoad?: Promise<void>;
  readonly memory = new RingBuffer<{
    time: number;
    heap: number | null;
    geometryBytes: number;
    textures: number;
    chunks: number;
  }>(3600);
  hud = false;
  panel = false;
  continueSimulation = false;
  backgroundCapture = false;
  private previousActive = false;
  private previousSuspended = false;
  private observer: PerformanceObserver | null = null;
  private instrumentation = new Instrumentation(profiler);
  private abort = new AbortController();
  private lastUI = 0;
  private lastMemory = 0;
  private callbackStart = 0;
  private disposed = false;
  private activeMode = "off";
  private abRestore: (() => void) | null = null;
  private abPose = new THREE.Quaternion();
  private abPosition = new THREE.Vector3();
  private sweep = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private previousPhysicsDebug = false;
  readonly sample: ComparisonSample = {
    interval: 0,
    cpu: 0,
    draws: 0,
    triangles: 0,
    heap: null,
    queued: 0,
  };
  private frameData = {
    interval: 0,
    gpu: null as number | null,
    gpuFrame: null as number | null,
    draws: 0,
    triangles: 0,
    objects: 0,
    chunks: 0,
    queued: 0,
    heap: null as number | null,
  };
  constructor(readonly bindings: ProfilerBindings) {
    this.rendererDiagnostics = new RendererDiagnostics(
      bindings.renderer,
      profiler,
    );
    this.inspector = new SceneInspector(bindings.scene);
    this.render = new RendererMetricsCollector(bindings.renderer);
    this.isolation = new IsolationController(
      this.inspector,
      bindings.scene,
      bindings.renderer,
      () => bindings.weather.current.snow > 0.5,
    );
    this.chunkView = new ChunkDebugView(
      bindings.scene,
      bindings.world.chunks,
      profiler,
      () => bindings.world.config.chunkSize,
    );
    this.recorder = new PerformanceRecorder(profiler, () => this.context());

    window.addEventListener(
      "keydown",
      (e) => {
        if ((e.code === "F9" || e.code === "F10") && !e.repeat) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (e.code === "F9") this.toggleHUD();
          else this.togglePanel();
        } else if (this.panel && e.code === "Escape") {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.bindings.input.externalEscapeHeld();
          this.togglePanel();
        }
      },
      { capture: true, signal: this.abort.signal },
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden)
          this.comparison.cancel("Comparison canceled while page was hidden.");
      },
      { signal: this.abort.signal },
    );
    this.comparison.onTest = (feature) => {
      if (feature === "profiler-overhead") this.mode("detailed");
      else this.isolation.set(feature, true);
    };
    try {
      this.observer = new PerformanceObserver((list) => {
        if (!profiler.enabled) return;
        for (const e of list.getEntries())
          profiler.event(
            `Browser long task ${e.duration.toFixed(1)} ms (attribution unavailable)`,
            "spike",
          );
      });
      this.observer.observe({ entryTypes: ["longtask"] });
    } catch {
      this.observer = null;
    }
    if (new URLSearchParams(location.search).get("profile") === "render")
      this.startRecording();
  }
  private syncUI(): void {
    if (this.ui) {
      this.ui.sync();
      return;
    }
    this.uiLoad ??= import("./PerformanceDevToolsUI")
      .then(({ PerformanceDevToolsUI }) => {
        if (!this.disposed) {
          this.ui = new PerformanceDevToolsUI(this);
          this.ui.sync();
        }
      })
      .catch((error) => {
        this.uiLoad = undefined;
        profiler.event(
          `Unable to load performance tools: ${String(error)}`,
          "error",
        );
      });
  }
  private mode(mode: "off" | "hud" | "detailed"): void {
    if (mode === this.activeMode) return;
    this.instrumentation.restore();
    this.rendererDiagnostics.restore();
    this.activeMode = mode;
    profiler.enabled = mode !== "off";
    profiler.detailed = mode === "detailed";
    if (mode !== "off") profiler.prepare();
    if (mode === "detailed") {
      this.instrument();
      this.rendererDiagnostics.install();
    }
    if (mode === "off") {
      profiler.clearTasks();
      this.isolation.restoreFrame();
      this.inspector.releaseCache();
    }
  }
  private refreshMode(): void {
    this.mode(
      this.panel || this.backgroundCapture
        ? "detailed"
        : this.hud
          ? "hud"
          : "off",
    );
  }
  clearRecording(): void {
    profiler.clear();
    this.rendererDiagnostics.clear();
  }
  startRecording(): void {
    this.clearRecording();
    profiler.recording = true;
    this.backgroundCapture = true;
    this.hud = true;
    this.refreshMode();
    this.syncUI();
  }
  stopRecording(): void {
    profiler.recording = false;
    this.backgroundCapture = false;
    this.refreshMode();
    this.syncUI();
  }
  toggleHUD(): void {
    this.hud = !this.hud;
    this.refreshMode();
    this.syncUI();
  }
  togglePanel(): void {
    if (this.panel) {
      this.comparison.cancel();
      this.isolation.restore([]);
      this.chunkView.mode = "off";
      this.chunkView.update();
      this.inspector.select(null);
      this.bindings.physicsDebug.enabled = this.previousPhysicsDebug;
      this.panel = false;
      this.bindings.input.externalOverlay = false;
      if (this.bindings.overlay) this.bindings.overlay.close();
      else {
        this.bindings.input.suspended =
          this.previousSuspended || this.bindings.store.survival.dead;
        if (
          this.previousActive &&
          !this.previousSuspended &&
          !this.bindings.store.survival.dead
        )
          this.bindings.input.resumeAfterOverlay();
      }
    } else {
      if (this.bindings.overlay && !this.bindings.overlay.open()) return;
      this.panel = true;
      this.previousPhysicsDebug = this.bindings.physicsDebug.enabled;
      this.previousActive = this.bindings.input.active;
      this.previousSuspended = this.bindings.input.suspended;
      this.bindings.input.release();
      this.bindings.input.suspended = true;
      this.bindings.input.externalOverlay = true;
    }
    this.refreshMode();
    this.syncUI();
  }
  get simulationActive(): boolean {
    return (
      this.panel && this.continueSimulation && this.comparison.phase === "idle"
    );
  }
  private instrument(): void {
    const i = this.instrumentation,
      b = this.bindings;
    for (const z of b.zones) i.wrap(z.target, z.method, z.name);
    for (const [target, method, name] of [
      [b.scene, "updateMatrixWorld", "render.world-matrices"],
      [b.world, "update", "world.update"],
      [b.world.chunks, "update", "terrain.streaming"],
      [b.world.chunks, "attachNext", "chunks.attach"],
      [b.world.chunks, "refreshDetails", "chunks.details.rebuild"],
      [b.terrainPhysics, "update", "terrain.physics.activation"],
      [b.terrainPhysics, "processPending", "terrain.colliders.streaming"],
      [b.terrainPhysics, "activate", "terrain.colliders.create"],
      [b.terrainPhysics, "deactivate", "terrain.colliders.remove"],
      [b.physics, "advance", "physics.advance"],
      [b.physics.world, "step", "physics.step"],
      [b.physics.world, "createCollider", "physics.collider.create"],
      [b.physics.world, "removeCollider", "physics.collider.remove"],
      [b.player, "step", "player.controller"],
      [b.animals, "update", "wildlife.streaming.animation"],
      [b.animals.navigation, "direction", "ai.navigation"],
      [b.animals.navigation, "findPath", "ai.pathfinding"],
      [b.weather, "update", "weather.update"],
      [b.store.weather, "sample", "weather.simulation"],
      [b.weather.renderer, "update", "weather.render-update"],
      [b.underground, "update", "caves.streaming"],
      [b.underground, "attach", "caves.mesh.collider.attach"],
      [b.underground, "refreshSurface", "caves.surface-cuts"],
      [b.underground.lighting, "update", "caves.lighting"],
      [b.underground.atmosphere, "update", "caves.particles.audio"],
      [b.buildings, "update", "buildings.update"],
      [b.buildings.renderer, "rebuild", "buildings.batches.rebuild"],
      [b.buildings.physics, "reconcile", "buildings.colliders"],
      [b.store, "snapshot", "save.snapshot"],
    ] as [object, string, string][])
      i.wrap(target, method, name);
    i.wrap(b.animals, "fixedStep", "wildlife.simulation", undefined, () =>
      this.isolation.hidden.has("wildlifeAI"),
    );
    i.wrap(b.world.chunks, "dispatch", "terrain.worker.dispatch");
    i.wrap(b.underground.streaming, "dispatch", "caves.worker.dispatch");
    i.wrap(
      TerrainGenerator.prototype,
      "height",
      "generation.height.main",
      "generation.height.calls",
    );
    i.wrap(
      TerrainGenerator.prototype,
      "surface",
      "generation.surface.main",
      "generation.surface.calls",
    );
    // Private TS fields exist at runtime; no public gameplay API is changed.
    for (const [field, zone] of [
      ["surfaces", "weather.surfaces"],
      ["clouds", "weather.clouds"],
      ["precipitation", "weather.particles"],
      ["lightning", "weather.lightning"],
    ] as const) {
      const target = (b.weather.renderer as unknown as Record<string, object>)[
        field
      ];
      if (target) i.wrap(target, "update", zone);
    }
    i.wrap(
      AnimalAIController.prototype,
      "tick",
      (receiver) =>
        `ai.species.${(receiver as AnimalAIController).definition.id}`,
      "ai.thinks",
    );
    i.wrap(
      b.animals,
      "lineOfSight",
      "ai.line-of-sight",
      "ai.lineOfSight.calls",
    );
    for (const method of [
      "castRay",
      "castRayAndGetNormal",
      "castShape",
      "intersectionWithShape",
      "intersectionsWithShape",
      "intersectionsWithRay",
      "projectPoint",
    ])
      i.wrap(
        b.physics.world,
        method,
        `physics.query.${method}`,
        "physics.queries",
      );
    i.wrap(
      RAPIER.KinematicCharacterController.prototype,
      "computeColliderMovement",
      "physics.character-query",
      "physics.characterQueries",
    );
    i.asyncWall(
      IndexedDBMutationRepository.prototype,
      "save",
      "IndexedDB.save",
    );
    i.asyncWall(
      IndexedDBMutationRepository.prototype,
      "load",
      "IndexedDB.load",
    );
  }
  beginFrame(): void {
    if (!profiler.enabled && this.comparison.phase === "idle") return;
    this.callbackStart = performance.now();
    this.isolation.restoreFrame();
    profiler.beginFrame();
  }
  beforeRender(): void {
    if (!profiler.enabled && this.comparison.phase === "idle") return;
    if (this.comparison.phase !== "idle") {
      this.bindings.camera.position.copy(this.abPosition);
      this.bindings.camera.quaternion.copy(this.abPose);
      if (
        this.comparison.path &&
        ["baseline", "test"].includes(this.comparison.phase)
      )
        this.bindings.camera.quaternion.premultiply(
          this.sweep.setFromAxisAngle(
            this.up,
            Math.sin(
              (this.comparison.elapsed / this.comparison.duration) *
                Math.PI *
                2,
            ) * 0.6,
          ),
        );
    }
    if (profiler.enabled) {
      if (performance.now() - this.inspector.refreshed >= 1500)
        this.refreshTags();
      this.inspector.refresh(performance.now());
      this.isolation.apply();
    }
    this.render.beforeRender(
      performance.now(),
      profiler.enabled && profiler.detailed && profiler.recording,
      profiler.nextFrameId,
    );
  }
  private refreshTags(): void {
    const b = this.bindings,
      field = (object: object, key: string) =>
        (object as Record<string, unknown>)[key],
      tag = (object: unknown, category: string, feature = "", name = "") => {
        if (object && (object as THREE.Object3D).isObject3D)
          profileObject(object as THREE.Object3D, category, feature, name);
      };
    for (const [key, chunk] of b.world.chunks.chunks) {
      tag(chunk.group, "Terrain", "", `Chunk ${key} near`);
      tag(chunk.terrainMesh, "Terrain", "", `Terrain ${key} near`);
      tag(field(chunk, "waterMesh"), "Water", "water", `Inland water ${key}`);
    }
    for (const [key, chunk] of b.world.chunks.distantChunks) {
      tag(chunk.mesh, "Terrain", "", `Terrain ${key} far`);
      for (const child of chunk.mesh.children)
        tag(child, "Water", "water", `Inland water ${key}`);
    }
    tag(
      field(b.animals.renderer, "group"),
      "Wildlife",
      "wildlife",
      "Wildlife batches",
    );
    tag(b.buildings.renderer.group, "Buildings", "", "Building batches");
    tag(
      field(b.buildings.renderer, "flames"),
      "Buildings",
      "buildingDecorations",
      "Campfire flames",
    );
    for (const [kind, batch] of b.buildings.renderer.batches)
      tag(batch.mesh, "Buildings", "", `Building ${kind}`);
    for (const [key, region] of b.underground.regions) {
      tag(region.group, "Caves", "", `Cave ${key}`);
      tag(region.mesh, "Caves", "", `Rock shell ${key}`);
      for (const child of region.group.children)
        if (
          child !== region.mesh &&
          !region.resourceMeshes.includes(child as THREE.InstancedMesh)
        )
          tag(
            child,
            (child as THREE.Mesh).material === b.underground.assets.water
              ? "Water"
              : "Caves",
            "caveDecorations",
            `Cave detail ${key}`,
          );
    }
    const wr = b.weather.renderer;
    tag(
      field(field(wr, "clouds") as object, "mesh"),
      "Weather",
      "clouds",
      "Cloud planes",
    );
    tag(
      field(wr.precipitation, "mesh"),
      "Weather",
      "precipitation",
      "Precipitation batch",
    );
    tag(
      field(wr.precipitation, "splashes"),
      "Weather",
      "precipitation",
      "Rain splashes",
    );
    tag(field(wr.lightning, "bolt"), "Weather", "lightning", "Lightning bolt");
    tag(
      field(wr.lightning, "light"),
      "Weather",
      "lightning",
      "Lightning light",
    );
    tag(
      field(field(b.world, "water") as object, "mesh"),
      "Water",
      "water",
      "Ocean horizon",
    );
    tag(
      field(b.underground.atmosphere, "mesh"),
      "Effects",
      "caveDecorations",
      "Cave dust and drips",
    );
    tag(
      field(b.underground.lighting, "flames"),
      "Buildings",
      "buildingDecorations",
      "Torch flames",
    );
    for (const light of b.underground.lighting.pool)
      tag(light, "Caves", "", "Pooled cave light");
    tag(b.camera, "Player", "", "Player camera / held equipment");
    for (const zone of b.zones) {
      const object = field(zone.target, "group") ?? field(zone.target, "root");
      if (zone.name.startsWith("effects"))
        tag(object, "Effects", "", "Harvest effects");
    }
  }
  afterRender(): void {
    this.render.afterRender();
  }
  endFrame(interval: number): void {
    if (this.disposed) return;
    if (!profiler.enabled && this.comparison.phase === "idle") return;
    const now = performance.now(),
      b = this.bindings;
    const collision = b.terrainPhysics.diagnostics;
    profiler.setCounter("terrain.colliders.queued", collision.queued);
    profiler.setCounter("terrain.colliders.sliceMs", collision.sliceMs);
    profiler.setCounter(
      "terrain.colliders.createdThisFrame",
      collision.created,
    );
    profiler.setCounter("terrain.colliders.completed", collision.completed);
    const r = this.render.snapshot(),
      heap =
        (performance as Performance & { memory?: { usedJSHeapSize: number } })
          .memory?.usedJSHeapSize ?? null;
    Object.assign(this.sample, {
      interval,
      cpu: now - this.callbackStart,
      draws: r.draws,
      triangles: r.triangles,
      heap,
      queued:
        b.world.chunks.queued +
        b.world.distant.queued +
        b.underground.streaming.queued +
        collision.queued +
        (b.preparation?.pending ?? 0),
    });
    if (profiler.enabled && now - this.lastMemory > 1000) {
      this.lastMemory = now;
      this.memory.push({
        time: now,
        heap,
        geometryBytes: this.inspector.geometryBytes,
        textures: r.textures,
        chunks: b.world.chunks.loadedCount + b.world.distant.patches.size,
      });
      this.chunkView.update();
    }
    if (profiler.enabled && now - this.lastUI >= 250) {
      this.lastUI = now;
      profiler.measure("profiler.ui", () => this.ui?.update());
    }
    if (
      !profiler.enabled &&
      this.comparison.phase !== "idle" &&
      now - this.lastUI >= 1000
    ) {
      this.lastUI = now;
      this.ui?.progressOnly();
    }
    const data = this.frameData;
    data.interval = interval;
    data.gpu = r.gpu;
    data.gpuFrame = r.gpuFrame;
    data.draws = r.draws;
    data.triangles = r.triangles;
    data.objects = this.inspector.rows.length;
    data.chunks = b.world.chunks.loadedCount + b.world.distant.patches.size;
    data.queued = this.sample.queued;
    data.heap = heap;
    profiler.finishFrame(data);
    this.sample.cpu = performance.now() - this.callbackStart;
    this.comparison.sample(interval / 1000, this.sample);
  }
  startComparison(feature: string): void {
    if (this.comparison.phase !== "idle") return;
    const b = this.bindings,
      original = this.isolation.snapshot(),
      auto = b.world.config.adaptiveQuality,
      pose = b.camera.quaternion.clone(),
      position = b.camera.position.clone(),
      continued = this.continueSimulation,
      recording = profiler.recording;
    this.continueSimulation = false;
    profiler.recording = true;
    b.world.config.adaptiveQuality = false;
    this.isolation.restore([]);
    this.abPose.copy(pose);
    this.abPosition.copy(position);
    const restore = () => {
      this.isolation.restore(original);
      b.world.config.adaptiveQuality = auto;
      b.camera.position.copy(position);
      b.camera.quaternion.copy(pose);
      this.continueSimulation = continued;
      profiler.recording = recording;
      this.abRestore = null;
      this.refreshMode();
    };
    this.abRestore = restore;
    this.comparison.start(feature, restore);
    this.ui?.update();
    if (feature === "profiler-overhead") this.mode("off");
  }
  cancelComparison(): void {
    this.comparison.cancel();
  }
  context(history = true): Record<string, unknown> {
    const b = this.bindings;
    return {
      game: "Terra",
      build: "Stage 12.5 / Mod API 1",
      three: THREE.REVISION,
      seed: b.store.seed,
      generator: b.store.generation.version,
      modProfile: modSession.profile(),
      browser: navigator.userAgent,
      platform: navigator.platform,
      devicePixelRatio: devicePixelRatio,
      renderer: this.render.snapshot(),
      rendererDiagnostics: this.rendererDiagnostics.snapshot(),
      renderPreparation: b.preparation
        ? {
            pending: b.preparation.pending,
            failures: b.preparation.failures,
            enabled: b.preparation.enabled,
            ...b.preparation.stats,
          }
        : null,
      quality: {
        renderDistance: b.world.config.renderDistance,
        detailDistance: b.world.config.detailDistance,
        weather: b.store.weather.settings.quality,
        renderScale: b.world.config.renderScale,
      },
      scene: {
        groups: this.inspector.groups,
        geometryBufferBytesEstimate: this.inspector.geometryBytes,
        textureBytesEstimate: this.inspector.textureBytes,
        truncated: this.inspector.truncated,
      },
      memoryTrend: history
        ? this.memory.all()
        : {
            count: this.memory.size,
            latest: this.memory.at(this.memory.size - 1),
          },
      comparison: this.comparison.result,
      isolation: this.isolation.snapshot(),
      notes: {
        postprocessing: "N/A: no postprocessing pipeline in this repository",
        poi: "N/A: no standalone POI manager in this repository; abandoned mines are Caves",
        gpuVRAM: "N/A: exact total VRAM is not exposed",
        meshUpload:
          "CPU mesh attachment is measured; GPU transfer time is included only in sampled passes, not isolated per chunk",
      },
    };
  }
  dispose(): void {
    this.disposed = true;
    this.comparison.cancel();
    this.abRestore?.();
    this.bindings.input.externalOverlay = false;
    this.abort.abort();
    this.observer?.disconnect();
    this.instrumentation.restore();
    this.rendererDiagnostics.dispose();
    this.isolation.dispose();
    this.render.dispose();
    this.inspector.dispose();
    this.chunkView.dispose();
    this.ui?.dispose();
    profiler.dispose();
  }
}
