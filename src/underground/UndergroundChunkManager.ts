import type { WorldConfig } from "../world/types";
import { profiler } from "../profiling/PerformanceProfiler";
import type { CaveData, CaveRequest, CaveResponse } from "./CaveTypes";
export interface CaveJob {
  x: number;
  z: number;
}
export class UndergroundChunkManager {
  private worker: Worker;
  private epoch = 0;
  private nextId = 0;
  private running: CaveRequest | null = null;
  private queue: CaveJob[] = [];
  private wanted = new Set<string>();
  private ready: CaveResponse[] = [];
  private pending = new Set<string>();
  private failed = new Set<string>();
  private retries = 0;
  private dead = false;
  lastError = "";
  generationMs = 0;
  onReady: (data: CaveData) => void = () => {};
  constructor(
    private config: () => WorldConfig,
    private factory: () => Worker = () =>
      new Worker(new URL("../workers/cave.worker.ts", import.meta.url), {
        type: "module",
      }),
  ) {
    this.worker = this.create();
  }
  private create(): Worker {
    const worker = this.factory();
    worker.onmessage = (event: MessageEvent<CaveResponse>) => {
      const r = event.data,
        job = this.running;
      if (!job || r.id !== job.id || r.epoch !== job.epoch) {
        profiler.count("caves.stale");
        return;
      }
      this.running = null;
      const key = `${r.x},${r.z}`;
      profiler.completeTask(
        "caves",
        r.id,
        key,
        r.generationMs ?? r.data?.generationMs,
        r.epoch !== this.epoch || !this.wanted.has(key),
      );
      this.pending.delete(key);
      if (r.epoch === this.epoch && this.wanted.has(key)) {
        if (r.error) {
          this.lastError = r.error;
          this.failed.add(key);
          profiler.count("caves.failures");
        } else if (r.data) this.ready.push(r);
      }
      this.dispatch();
    };
    worker.onerror = (event) => {
      profiler.count("caves.failures");
      this.lastError = event.message || "Cave worker failed";
      const old = this.running;
      if (old) profiler.cancelTask("caves", old.id);
      this.running = null;
      worker.terminate();
      if (!this.dead && this.retries++ < 2) {
        if (old) {
          this.pending.delete(`${old.x},${old.z}`);
          if (this.wanted.has(`${old.x},${old.z}`)) this.queue.unshift(old);
        }
        this.worker = this.create();
        this.dispatch();
      }
    };
    return worker;
  }
  setWanted(jobs: CaveJob[], loaded: ReadonlySet<string>): void {
    this.wanted = new Set(jobs.map((j) => `${j.x},${j.z}`));
    this.ready = this.ready.filter((r) => this.wanted.has(`${r.x},${r.z}`));
    this.queue = jobs.filter(
      (j) =>
        !this.failed.has(`${j.x},${j.z}`) &&
        !loaded.has(`${j.x},${j.z}`) &&
        !this.pending.has(`${j.x},${j.z}`) &&
        !this.ready.some((r) => r.x === j.x && r.z === j.z),
    );
    if (profiler.enabled)
      profiler.reconcileQueue(
        "caves",
        this.queue.map((j) => `${j.x},${j.z}`),
      );
    this.dispatch();
  }
  private dispatch(): void {
    if (this.dead || this.running || this.ready.length >= 2) return;
    const job = this.queue.shift();
    if (!job) return;
    const request: CaveRequest = {
      ...job,
      id: ++this.nextId,
      epoch: this.epoch,
      config: structuredClone(this.config()),
    };
    this.running = request;
    this.pending.add(`${job.x},${job.z}`);
    profiler.startTask("caves", request.id, `${job.x},${job.z}`);
    profiler.count("caves.dispatched");
    this.worker.postMessage(request);
  }
  pump(): void {
    const r = this.ready.shift();
    if (r?.data && r.epoch === this.epoch && this.wanted.has(`${r.x},${r.z}`)) {
      this.generationMs = r.data.generationMs;
      this.onReady(r.data);
    }
    this.dispatch();
  }
  get queued(): number {
    return (
      this.queue.length + this.ready.length + Number(Boolean(this.running))
    );
  }
  get diagnostics() {
    return {
      workers: this.dead ? 0 : 1,
      running: Number(Boolean(this.running)),
      queued: this.queue.length,
      ready: this.ready.length,
      error: this.lastError,
    };
  }
  reset(): void {
    profiler.clearTasks("caves");
    this.epoch++;
    this.worker.terminate();
    this.running = null;
    this.pending.clear();
    this.failed.clear();
    this.ready = [];
    this.queue = [];
    this.wanted.clear();
    this.lastError = "";
    this.retries = 0;
    if (!this.dead) this.worker = this.create();
  }
  dispose(): void {
    this.dead = true;
    this.reset();
  }
}
