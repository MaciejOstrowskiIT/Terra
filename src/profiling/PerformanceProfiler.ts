import { RingBuffer, distribution } from "./RingBuffer";

export interface FrameSample {
  id: number;
  time: number;
  interval: number;
  cpu: number;
  gpu: number | null;
  gpuFrame: number | null;
  draws: number;
  triangles: number;
  objects: number;
  chunks: number;
  queued: number;
  heap: number | null;
  zones: Record<string, number>;
  mode: "hud" | "detailed";
}
export interface ProfilerEvent {
  time: number;
  message: string;
  kind: "spike" | "worker" | "resource" | "error";
  frame: number;
  context?: unknown;
}
interface Zone {
  name: string;
  last: number;
  calls: number;
  total: number;
  exclusive: number;
  max: number;
  history: RingBuffer<number>;
  times: RingBuffer<number>;
}
interface Scope {
  name: string;
  start: number;
  children: number;
}
export interface WorkerSample {
  family: string;
  key: string;
  compute: number | null;
  latency: number | null;
  queue: number | null;
  stale: boolean;
  time: number;
}
export class PerformanceProfiler {
  enabled = false;
  detailed = false;
  recording = true;
  readonly frames = new RingBuffer<FrameSample>(16384);
  readonly events = new RingBuffer<ProfilerEvent>(120);
  readonly workers = new RingBuffer<WorkerSample>(512);
  readonly thresholds = {
    frame: 16.67,
    severe: 33.33,
    draws: 1000,
    triangles: 2_000_000,
    chunk: 80,
    ai: 3,
  };
  readonly counters = new Map<string, number>();
  private zones = new Map<string, Zone>();
  private stack: Scope[] = [];
  private queued = new Map<string, number>();
  private running = new Map<
    string,
    { start: number; queued: number | null; key: string }
  >();
  private frameZones: Record<string, number> = {};
  private frameStart = 0;
  private serial = 0;
  private collecting = false;
  private lastEvent = -Infinity;
  private pool: FrameSample[] = [];
  private activeFrame: FrameSample | null = null;
  private scopes = Array.from({ length: 48 }, () => ({
    name: "",
    start: 0,
    children: 0,
  }));
  constructor(readonly now: () => number = () => performance.now()) {}
  get nextFrameId(): number {
    return this.serial + 1;
  }
  prepare(): void {
    if (!this.pool.length)
      this.pool = Array.from({ length: this.frames.capacity }, () => ({
        id: 0,
        time: 0,
        interval: 0,
        cpu: 0,
        gpu: null,
        gpuFrame: null,
        draws: 0,
        triangles: 0,
        objects: 0,
        chunks: 0,
        queued: 0,
        heap: null,
        zones: Object.create(null) as Record<string, number>,
        mode: "hud",
      }));
  }
  beginFrame(): void {
    if (!this.enabled || !this.recording) return;
    this.prepare();
    this.collecting = true;
    this.frameStart = this.now();
    this.activeFrame = this.pool[this.serial % this.frames.capacity];
    this.frameZones = this.activeFrame.zones;
    for (const key of Object.keys(this.frameZones)) delete this.frameZones[key];
  }
  begin(name: string): number {
    if (!this.enabled || !this.recording || !this.detailed) return -1;
    if (!this.zones.has(name)) {
      if (this.zones.size >= 160) return -1;
      this.zones.set(name, {
        name,
        last: 0,
        calls: 0,
        total: 0,
        exclusive: 0,
        max: 0,
        history: new RingBuffer(256),
        times: new RingBuffer(256),
      });
    }
    if (this.stack.length >= 48) return -1;
    const scope = this.scopes[this.stack.length];
    scope.name = name;
    scope.start = this.now();
    scope.children = 0;
    this.stack.push(scope);
    return this.stack.length;
  }
  end(token: number): void {
    if (token < 0) return;
    if (token !== this.stack.length) {
      this.stack = [];
      return;
    }
    const scope = this.stack.pop()!,
      duration = Math.max(0, this.now() - scope.start),
      zone = this.zones.get(scope.name)!;
    zone.last = duration;
    zone.calls++;
    zone.total += duration;
    zone.exclusive += Math.max(0, duration - scope.children);
    zone.max = Math.max(zone.max, duration);
    zone.history.push(duration);
    zone.times.push(scope.start + duration);
    if (this.stack.length) this.stack.at(-1)!.children += duration;
    if (this.collecting)
      this.frameZones[scope.name] =
        (this.frameZones[scope.name] ?? 0) + duration;
    if (
      duration > this.thresholds.severe &&
      [
        "chunks.mesh.create",
        "terrain.colliders.create",
        "caves.mesh.collider.attach",
        "render.submit",
        "buildings.batches.rebuild",
      ].includes(scope.name)
    )
      this.event(
        `Measured ${scope.name}: ${duration.toFixed(1)} ms main-thread CPU`,
        "spike",
      );
  }
  measure<T>(name: string, fn: () => T): T {
    if (!this.enabled || !this.detailed || !this.recording) return fn();
    const token = this.begin(name);
    try {
      return fn();
    } finally {
      this.end(token);
    }
  }
  count(name: string, amount = 1): void {
    if (
      (this.enabled && this.counters.size < 256) ||
      (this.enabled && this.counters.has(name))
    )
      this.counters.set(name, (this.counters.get(name) ?? 0) + amount);
  }
  setCounter(name: string, value: number): void {
    if (
      this.enabled &&
      Number.isFinite(value) &&
      (this.counters.size < 256 || this.counters.has(name))
    )
      this.counters.set(name, value);
  }
  finishFrame(
    data: Omit<FrameSample, "id" | "time" | "cpu" | "zones" | "mode">,
  ): FrameSample | null {
    if (!this.collecting) return null;
    this.collecting = false;
    while (this.stack.length) this.end(this.stack.length);
    const sample = this.activeFrame!;
    Object.assign(sample, data);
    sample.id = ++this.serial;
    sample.time = this.now();
    sample.cpu = sample.time - this.frameStart;
    sample.mode = this.detailed ? "detailed" : "hud";
    this.frames.push(sample);
    if (
      sample.interval > this.thresholds.severe &&
      sample.time - this.lastEvent > 150
    ) {
      const recent: FrameSample[] = [];
      for (let i = Math.max(0, this.frames.size - 8); i < this.frames.size; i++)
        recent.push(structuredClone(this.frames.at(i)!));
      this.lastEvent = sample.time;
      this.events.push({
        time: sample.time,
        frame: sample.id,
        kind: "spike",
        message: `Frame interval ${sample.interval.toFixed(1)} ms; CPU callback ${sample.cpu.toFixed(1)} ms`,
        context: { sample: structuredClone(sample), recent },
      });
    }
    return sample;
  }
  frameWindow(seconds = 60): FrameSample[] {
    const end = this.recording
        ? this.now()
        : (this.frames.at(this.frames.size - 1)?.time ?? this.now()),
      cutoff = end - seconds * 1000;
    return this.frames.all().filter((f) => f.time >= cutoff);
  }
  stats(seconds = 60) {
    return distribution(this.frameWindow(seconds).map((f) => f.interval));
  }
  zoneStats() {
    return [...this.zones.values()]
      .map((z) => {
        const span = (z.times.at(z.times.size - 1) ?? 0) - (z.times.at(0) ?? 0);
        return {
          ...distribution(z.history.all()),
          name: z.name,
          last: z.last,
          calls: z.calls,
          total: z.total,
          exclusive: z.exclusive,
          max: z.max,
          frequency: span > 0 ? ((z.times.size - 1) * 1000) / span : null,
        };
      })
      .sort((a, b) => b.total - a.total);
  }
  event(
    message: string,
    kind: ProfilerEvent["kind"] = "resource",
    context?: unknown,
  ): void {
    if (this.enabled)
      this.events.push({
        time: this.now(),
        message,
        kind,
        frame: this.serial,
        context,
      });
  }
  queuedTask(family: string, key: string): void {
    if (
      this.enabled &&
      !this.queued.has(`${family}:${key}`) &&
      this.queued.size < 2048
    )
      this.queued.set(`${family}:${key}`, this.now());
  }
  reconcileQueue(family: string, keys: readonly string[]): void {
    if (!this.enabled) return;
    const valid = new Set(keys.map((key) => `${family}:${key}`));
    for (const key of this.queued.keys())
      if (key.startsWith(family + ":") && !valid.has(key))
        this.queued.delete(key);
    for (const key of keys) this.queuedTask(family, key);
  }
  startTask(family: string, id: number, key: string): void {
    if (!this.enabled) return;
    if (this.running.size >= 128)
      this.running.delete(this.running.keys().next().value!);
    const token = `${family}:${key}`;
    this.running.set(`${family}:${id}`, {
      start: this.now(),
      queued: this.queued.get(token) ?? null,
      key,
    });
    this.queued.delete(token);
  }
  cancelTask(family: string, id: number): void {
    if (this.running.delete(`${family}:${id}`))
      this.count(`${family}.cancelled`);
  }
  completeTask(
    family: string,
    id: number,
    key: string,
    compute: number | undefined,
    stale = false,
  ): void {
    if (!this.enabled) return;
    const token = `${family}:${id}`,
      job = this.running.get(token),
      time = this.now();
    this.running.delete(token);
    const sample: WorkerSample = {
      family,
      key,
      compute:
        compute !== undefined && Number.isFinite(compute) ? compute : null,
      latency: job ? time - (job.queued ?? job.start) : null,
      queue: job?.queued != null ? job.start - job.queued : null,
      stale,
      time,
    };
    this.workers.push(sample);
    if (stale) this.count(`${family}.stale`);
    if (sample.compute !== null && sample.compute > this.thresholds.chunk)
      this.event(
        `${family} worker computation ${sample.compute.toFixed(1)} ms (${key})`,
        "worker",
        sample,
      );
  }
  clearTasks(family?: string): void {
    for (const map of [this.running, this.queued])
      for (const key of map.keys())
        if (!family || key.startsWith(family + ":")) map.delete(key);
  }
  asyncLatency(name: string, start: number): void {
    if (this.enabled)
      this.event(
        `${name}: ${(this.now() - start).toFixed(1)} ms asynchronous wall latency`,
        "worker",
      );
  }
  clear(): void {
    this.frames.clear();
    this.events.clear();
    this.workers.clear();
    this.zones.clear();
    this.stack = [];
    this.counters.clear();
    this.frameZones = {};
    this.collecting = false;
    this.clearTasks();
  }
  dispose(): void {
    this.enabled = false;
    this.clear();
    this.pool = [];
    this.activeFrame = null;
  }
}
export const profiler = new PerformanceProfiler();
