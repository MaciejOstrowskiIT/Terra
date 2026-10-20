import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { RingBuffer, distribution } from "../src/profiling/RingBuffer";
import {
  PerformanceProfiler,
  profiler,
} from "../src/profiling/PerformanceProfiler";
import { Instrumentation } from "../src/profiling/Instrumentation";
import { RendererMetricsCollector } from "../src/profiling/RendererMetrics";
import { SceneInspector } from "../src/profiling/SceneInspector";
import { IsolationController } from "../src/profiling/IsolationController";
import { PerformanceComparison } from "../src/profiling/PerformanceComparison";
import { PerformanceRecorder } from "../src/profiling/PerformanceRecorder";
import { createModPerformanceAPI } from "../src/profiling/ModPerformanceAPI";
import { UndergroundChunkManager } from "../src/underground/UndergroundChunkManager";
import { defaultConfig } from "../src/world/types";
import type { CaveRequest, CaveResponse } from "../src/underground/CaveTypes";
import {
  WorldMutationStore,
  type WorldSave,
} from "../src/persistence/WorldMutationStore";

const frame = {
  interval: 16,
  gpu: null,
  gpuFrame: null,
  draws: 10,
  triangles: 100,
  objects: 4,
  chunks: 2,
  queued: 0,
  heap: null,
};
function clock() {
  let now = 0;
  const p = new PerformanceProfiler(() => now);
  p.enabled = p.detailed = true;
  return {
    p,
    set: (n: number) => {
      now = n;
    },
  };
}
function renderer(supported = false) {
  const backend = {
    isWebGPUBackend: true,
    trackTimestamp: false,
    device: { features: new Set(supported ? ["timestamp-query"] : []) },
    defaultRenderPassdescriptor: { timestampWrites: {} },
  };
  const render = {
    backend,
    info: {
      render: { drawCalls: 21, triangles: 123, frameCalls: 1 },
      compute: { frameCalls: 0 },
      memory: { geometries: 5, textures: 2 },
    },
    domElement: { width: 800, height: 600 },
    getPixelRatio: () => 1.5,
    shadowMap: { enabled: true },
    resolveTimestampsAsync: vi.fn(async () => 3),
  };
  return {
    render: render as unknown as THREE.WebGPURenderer,
    backend,
    resolve: render.resolveTimestampsAsync,
  };
}
afterEach(() => {
  profiler.dispose();
  profiler.recording = true;
  vi.restoreAllMocks();
});

describe("performance timing, resources and isolation", () => {
  it("calculates raw frame averages, percentiles and slowest-one-percent FPS", () => {
    expect(distribution([]).count).toBe(0);
    const s = distribution([...Array(99).fill(10), 100]);
    expect(s.average).toBe(10.9);
    expect(s.p95).toBe(10);
    expect(s.p99).toBe(10);
    expect(s.low1).toBe(10);
    expect(s.fps).toBeCloseTo(1000 / 10.9);
  });
  it("bounds rings and keeps chronological ordering after rollover", () => {
    const ring = new RingBuffer<number>(3);
    for (let i = 0; i < 8; i++) ring.push(i);
    expect(ring.all()).toEqual([5, 6, 7]);
    expect(ring.at(-1)).toBeUndefined();
    ring.clear();
    expect(ring.size).toBe(0);
  });
  it("tracks nested inclusive and exclusive zones without adding overlaps to callback time", () => {
    const { p, set } = clock();
    p.beginFrame();
    set(1);
    const parent = p.begin("parent");
    set(3);
    const child = p.begin("child");
    set(8);
    p.end(child);
    set(10);
    p.end(parent);
    set(12);
    const sample = p.finishFrame(frame)!;
    expect(sample.cpu).toBe(12);
    expect(sample.zones).toEqual({ parent: 9, child: 5 });
    const a = p.zoneStats().find((z) => z.name === "parent")!;
    expect(a.total).toBe(9);
    expect(a.exclusive).toBe(4);
    expect(a.calls).toBe(1);
  });
  it("cleans zone scopes on exceptions and preserves receiver/result", () => {
    const { p, set } = clock();
    const object = {
      value: 4,
      run(n: number) {
        set(5);
        return this.value + n;
      },
      fail() {
        set(8);
        throw new Error("boom");
      },
    };
    const original = object.run,
      patches = new Instrumentation(p);
    patches.wrap(object, "run", "run");
    patches.wrap(object, "fail", "fail");
    expect(object.run(3)).toBe(7);
    expect(() => object.fail()).toThrow("boom");
    expect(p.measure("next", () => 42)).toBe(42);
    expect(p.zoneStats().find((z) => z.name === "next")!.exclusive).toBe(0);
    patches.restore();
    expect(object.run).toBe(original);
  });
  it("restores inherited methods without retaining instance overrides", () => {
    const { p } = clock();
    class Target {
      run() {
        return 4;
      }
    }
    const object = new Target(),
      patches = new Instrumentation(p);
    patches.wrap(object, "run", "method");
    expect(Object.hasOwn(object, "run")).toBe(true);
    patches.restore();
    expect(Object.hasOwn(object, "run")).toBe(false);
    expect(object.run()).toBe(4);
  });
  it("does no clock reads or histories in disabled mode", () => {
    const now = vi.fn(() => 0),
      p = new PerformanceProfiler(now);
    expect(p.measure("off", () => 7)).toBe(7);
    p.beginFrame();
    p.count("off");
    p.queuedTask("terrain", "0,0");
    expect(p.finishFrame(frame)).toBeNull();
    expect(now).not.toHaveBeenCalled();
    expect(p.zoneStats()).toEqual([]);
    expect(p.counters.size).toBe(0);
  });
  it("reuses bounded frame slots and pauses recording", () => {
    const { p, set } = clock();
    for (let i = 0; i < p.frames.capacity + 10; i++) {
      set(i * 16);
      p.beginFrame();
      set(i * 16 + 2);
      p.finishFrame(frame);
    }
    expect(p.frames.size).toBe(p.frames.capacity);
    expect(p.frames.at(0)?.id).toBe(11);
    expect(p.frames.at(p.frames.capacity - 1)?.id).toBe(p.frames.capacity + 10);
    p.recording = false;
    p.beginFrame();
    expect(p.finishFrame(frame)).toBeNull();
    p.clear();
    expect(p.frames.size).toBe(0);
    p.dispose();
    expect(p.enabled).toBe(false);
  });
  it("closes unfinished frame scopes after an update throws", () => {
    const { p, set } = clock();
    p.beginFrame();
    p.begin("update");
    set(5);
    p.finishFrame(frame);
    expect(p.zoneStats()[0].total).toBe(5);
    p.beginFrame();
    const token = p.begin("next");
    set(7);
    p.end(token);
    expect(p.zoneStats().find((z) => z.name === "next")?.total).toBe(2);
  });
  it("captures independent stutter snapshots that survive ring reuse", () => {
    const { p, set } = clock();
    p.beginFrame();
    set(70);
    p.finishFrame({ ...frame, interval: 70 });
    const event = p.events.at(0)!;
    expect(event.message).toContain("70.0");
    expect(event.context).toHaveProperty("sample.interval", 70);
    p.clear();
    expect(event.context).toHaveProperty("sample.interval", 70);
  });
  it("keeps the selected timeline window anchored to the last frame when paused", () => {
    const { p, set } = clock();
    p.beginFrame();
    set(2);
    p.finishFrame(frame);
    p.recording = false;
    set(120000);
    expect(p.frameWindow(10)).toHaveLength(1);
    expect(p.stats(10).average).toBe(16);
  });
  it("reports recent invocation frequency from measured call timestamps", () => {
    const { p, set } = clock();
    const first = p.begin("ai");
    set(1);
    p.end(first);
    set(1000);
    const second = p.begin("ai");
    set(1001);
    p.end(second);
    expect(p.zoneStats()[0].frequency).toBe(1);
  });
  it("separates worker computation, queue wait, task latency and stale results", () => {
    const { p, set } = clock();
    p.queuedTask("terrain", "0,0");
    set(5);
    p.startTask("terrain", 1, "0,0");
    set(25);
    p.completeTask("terrain", 1, "0,0", 11, true);
    expect(p.workers.at(0)).toMatchObject({
      compute: 11,
      latency: 25,
      queue: 5,
      stale: true,
    });
    expect(p.counters.get("terrain.stale")).toBe(1);
    p.startTask("caves", 2, "1,1");
    p.clearTasks("caves");
    set(30);
    p.completeTask("caves", 2, "1,1", 3);
    expect(p.workers.at(1)?.latency).toBeNull();
    p.startTask("terrain", 3, "2,2");
    p.cancelTask("terrain", 3);
    expect(p.counters.get("terrain.cancelled")).toBe(1);
  });
  it("records async wall latency separately from synchronous initiating CPU", async () => {
    const { p, set } = clock();
    let resolve!: () => void;
    const target = {
        save() {
          set(2);
          return new Promise<void>((r) => {
            resolve = r;
          });
        },
      },
      patches = new Instrumentation(p);
    patches.asyncWall(target, "save", "save");
    const promise = target.save();
    set(102);
    resolve();
    await promise;
    expect(p.zoneStats()[0].total).toBe(2);
    expect(p.events.at(0)?.message).toContain("102.0 ms asynchronous wall");
    patches.restore();
  });
  it("reads Three common Info fields and real canvas dimensions", () => {
    const { render } = renderer();
    const collector = new RendererMetricsCollector(render),
      metrics = collector.snapshot();
    expect(metrics).toMatchObject({
      backend: "WebGPU",
      draws: 21,
      triangles: 123,
      renderCalls: 1,
      width: 800,
      height: 600,
      pixelRatio: 1.5,
      geometries: 5,
    });
    collector.dispose();
  });
  it("does not read unsupported GPU timers or fabricate GPU duration", () => {
    const { render, resolve } = renderer();
    const collector = new RendererMetricsCollector(render);
    collector.beforeRender(0, true, 1);
    collector.afterRender();
    expect(resolve).not.toHaveBeenCalled();
    expect(collector.snapshot().gpu).toBeNull();
    expect(collector.reason).toContain("does not expose");
    collector.dispose();
  });
  it("samples GPU queries at most 4Hz, stops cached timestamps and associates the resolved frame", async () => {
    const { render, backend, resolve } = renderer(true);
    resolve.mockImplementation(async () => {
      expect(backend.trackTimestamp).toBe(true);
      return 4;
    });
    const collector = new RendererMetricsCollector(render);
    collector.beforeRender(0, true, 10);
    expect(backend.trackTimestamp).toBe(true);
    collector.afterRender();
    expect(backend.trackTimestamp).toBe(false);
    expect(backend.defaultRenderPassdescriptor).not.toHaveProperty(
      "timestampWrites",
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(collector.gpu).toBe(4);
    expect(collector.gpuFrame).toBe(10);
    collector.beforeRender(100, true, 11);
    collector.afterRender();
    expect(resolve).toHaveBeenCalledTimes(1);
    collector.dispose();
  });
  it("ignores pending GPU results after disposal", async () => {
    const { render, resolve } = renderer(true);
    let done!: (value: number) => void;
    resolve.mockImplementation(
      () =>
        new Promise<number>((r) => {
          done = r;
        }),
    );
    const collector = new RendererMetricsCollector(render);
    collector.beforeRender(0, true, 1);
    collector.afterRender();
    collector.dispose();
    done(5);
    await Promise.resolve();
    expect(collector.gpu).toBeNull();
  });
  it("groups inherited categories and visibility with instanced triangle counts", () => {
    const scene = new THREE.Scene(),
      group = new THREE.Group(),
      geometry = new THREE.BoxGeometry(),
      material = new THREE.MeshBasicNodeMaterial();
    group.userData.profileCategory = "Vegetation";
    group.visible = false;
    const mesh = new THREE.InstancedMesh(geometry, material, 2);
    mesh.count = 2;
    group.add(mesh);
    scene.add(group);
    const inspector = new SceneInspector(scene);
    inspector.refresh(0, true);
    expect(inspector.groups[0]).toMatchObject({
      name: "Vegetation",
      objects: 2,
      visible: 0,
      meshes: 1,
      instanced: 1,
      instances: 2,
      triangles: 24,
    });
    inspector.dispose();
    geometry.dispose();
    material.dispose();
    mesh.dispose();
  });
  it("deduplicates shared geometry buffers across meshes and refreshes only at the throttle", () => {
    const scene = new THREE.Scene(),
      geometry = new THREE.BoxGeometry(),
      material = new THREE.MeshBasicNodeMaterial(),
      a = new THREE.Mesh(geometry, material),
      b = new THREE.Mesh(geometry, material);
    scene.add(a, b);
    const inspector = new SceneInspector(scene);
    inspector.refresh(0, true);
    const bytes = inspector.geometryBytes;
    expect(inspector.geometries).toBe(1);
    scene.remove(a);
    inspector.refresh(500);
    expect(inspector.objects.has(a.id)).toBe(true);
    inspector.refresh(1600);
    expect(inspector.objects.has(a.id)).toBe(false);
    expect(inspector.geometryBytes).toBe(bytes);
    inspector.dispose();
    geometry.dispose();
    material.dispose();
  });
  it("selects object bounds, excludes highlight geometry and disposes the helper", () => {
    const scene = new THREE.Scene(),
      geometry = new THREE.BoxGeometry(),
      material = new THREE.MeshBasicNodeMaterial(),
      mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(2, 3, 4);
    scene.add(mesh);
    scene.updateMatrixWorld(true);
    const inspector = new SceneInspector(scene);
    inspector.refresh(0, true);
    inspector.select(mesh.id);
    expect(inspector.details()).toMatchObject({ position: [2, 3, 4] });
    inspector.refresh(2, true);
    expect(inspector.rows).toHaveLength(1);
    inspector.dispose();
    expect(scene.children).toEqual([mesh]);
    geometry.dispose();
    material.dispose();
  });
  it("isolates visual objects/lights and restores original values", () => {
    const scene = new THREE.Scene(),
      mesh = new THREE.Mesh(
        new THREE.BoxGeometry(),
        new THREE.MeshBasicNodeMaterial(),
      ),
      light = new THREE.PointLight("#fff", 3);
    mesh.userData.profileFeature = "trees";
    scene.add(mesh, light);
    const inspector = new SceneInspector(scene);
    inspector.refresh(0, true);
    const { render } = renderer();
    const isolation = new IsolationController(
      inspector,
      scene,
      render,
      () => false,
    );
    isolation.set("trees", true);
    isolation.set("lights", true);
    isolation.set("shadows", true);
    isolation.apply();
    expect(mesh.visible).toBe(false);
    expect(light.intensity).toBe(0);
    expect(render.shadowMap.enabled).toBe(false);
    isolation.restoreFrame();
    expect(mesh.visible).toBe(true);
    expect(light.intensity).toBe(3);
    expect(render.shadowMap.enabled).toBe(true);
    isolation.dispose();
    inspector.dispose();
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  });
  it("leaves actual world saves untouched by visual isolation", async () => {
    let saved: WorldSave | undefined;
    const store = new WorldMutationStore({
      load: async () => undefined,
      save: async (data) => {
        saved = data;
      },
      delete: async () => {},
      close() {},
    });
    await store.loadSeed("profile-safe");
    store.inventory.add("wood", 20);
    await store.flush();
    const before = store.snapshot();
    const scene = new THREE.Scene(),
      group = new THREE.Group();
    group.userData.profileFeature = "trees";
    scene.add(group);
    const inspector = new SceneInspector(scene);
    inspector.refresh(0, true);
    const isolation = new IsolationController(
      inspector,
      scene,
      renderer().render,
      () => false,
    );
    isolation.set("trees", true);
    isolation.apply();
    expect(store.snapshot()).toEqual(before);
    expect(saved?.inventory).toEqual(before.inventory);
    isolation.dispose();
    inspector.dispose();
    store.dispose();
  });
  it("compares baseline/test samples and always restores temporary state", () => {
    let hidden = false,
      restored = 0;
    const comparison = new PerformanceComparison();
    comparison.duration = 2;
    comparison.onTest = () => {
      hidden = true;
    };
    comparison.start("trees", () => {
      hidden = false;
      restored++;
    });
    const a = {
      interval: 20,
      cpu: 10,
      draws: 100,
      triangles: 1000,
      heap: 2000,
      queued: 0,
    };
    comparison.sample(2, a);
    comparison.sample(2, a);
    expect(hidden).toBe(true);
    comparison.sample(2, a);
    comparison.sample(2, { ...a, interval: 10, draws: 50 });
    expect(comparison.phase).toBe("idle");
    expect(hidden).toBe(false);
    expect(restored).toBe(1);
    expect(comparison.result?.fpsDifference).toBe(50);
    expect(comparison.result?.drawDifference).toBe(-50);
  });
  it("restores comparison state on cancel, toggle exceptions and streaming timeout", () => {
    const comparison = new PerformanceComparison(),
      restore = vi.fn();
    comparison.start("x", restore);
    comparison.cancel();
    expect(restore).toHaveBeenCalledTimes(1);
    comparison.start("x", restore);
    comparison.sample(31, {
      interval: 10,
      cpu: 2,
      draws: 1,
      triangles: 1,
      heap: null,
      queued: 3,
    });
    expect(comparison.error).toContain("Streaming");
    expect(restore).toHaveBeenCalledTimes(2);
    comparison.duration = 1;
    comparison.onTest = () => {
      throw new Error("bad toggle");
    };
    comparison.start("x", restore);
    const sample = {
      interval: 10,
      cpu: 2,
      draws: 1,
      triangles: 1,
      heap: null,
      queued: 0,
    };
    comparison.sample(2, sample);
    comparison.sample(1, sample);
    expect(comparison.phase).toBe("idle");
    expect(restore).toHaveBeenCalledTimes(3);
  });
  it("exports local JSON/CSV with nullable metrics and captured zone columns", () => {
    const { p, set } = clock();
    p.beginFrame();
    const t = p.begin("terrain");
    set(4);
    p.end(t);
    set(7);
    p.finishFrame(frame);
    const recorder = new PerformanceRecorder(p, () => ({
      seed: "test",
      backend: "WebGPU",
    }));
    const json = JSON.parse(recorder.json());
    expect(json.format).toBe("terra-performance");
    expect(json.frames[0].gpu).toBeNull();
    expect(json.frames[0].cpu).toBe(7);
    const csv = recorder.csv();
    expect(csv).toContain("terrain_inclusive_ms");
    expect(csv.split("\r\n")).toHaveLength(2);
  });
  it("registers optional namespaced mod zones/counters/categories without fabricated timings", () => {
    let setup = true;
    const api = createModPerformanceAPI("example", () => {
      if (!setup) throw new Error("setup closed");
    });
    api.registerZone("logic");
    api.registerCounter("entities");
    api.registerCategory("props");
    setup = false;
    expect(() => api.measure("unknown", () => 0)).toThrow();
    expect(api.measure("logic", () => 4)).toBe(4);
    expect(profiler.zoneStats()).toEqual([]);
    profiler.enabled = profiler.detailed = true;
    api.measure("logic", () => 5);
    api.counter("entities", 7);
    const object = { userData: {} };
    api.tagObject(object, "props");
    expect(profiler.zoneStats()[0].name).toBe("mod:example/logic");
    expect(profiler.counters.get("mod:example/entities")).toBe(7);
    expect(object.userData).toHaveProperty(
      "profileCategory",
      "mod:example/props",
    );
    expect(() => api.registerZone("late")).toThrow("setup closed");
  });
  it("records real cave task lifecycle without altering cancellation semantics", () => {
    class WorkerStub {
      onmessage: ((e: MessageEvent<CaveResponse>) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      last: CaveRequest | null = null;
      postMessage(r: CaveRequest) {
        this.last = r;
      }
      terminate() {}
    }
    const workers: WorkerStub[] = [];
    profiler.enabled = true;
    const manager = new UndergroundChunkManager(
      () => defaultConfig,
      () => {
        const w = new WorkerStub();
        workers.push(w);
        return w as unknown as Worker;
      },
    );
    manager.setWanted([{ x: 1, z: 2 }], new Set());
    const request = workers[0].last!;
    workers[0].onmessage!({
      data: {
        id: request.id,
        epoch: request.epoch,
        x: 1,
        z: 2,
        generationMs: 12,
      },
    } as MessageEvent<CaveResponse>);
    expect(profiler.workers.at(0)).toMatchObject({
      family: "caves",
      key: "1,2",
      compute: 12,
      stale: false,
    });
    manager.reset();
    expect(manager.queued).toBe(0);
    manager.dispose();
    expect(manager.diagnostics.workers).toBe(0);
  });
});
