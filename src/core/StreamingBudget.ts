import { profiler } from "../profiling/PerformanceProfiler";

/** Shared soft CPU budget for client streaming only. Time spent in unrelated
 * gameplay is not charged. Indivisible operations and urgent ground may exceed it.
 */
export class StreamingBudget {
  readonly stats = { usedMs: 0, overrunMs: 0, deferred: 0, frames: 0 };
  /** More work is allowed only while a readiness loader owns the screen. */
  loading = false;
  get effectiveLimitMs(): number {
    return this.loading ? Math.max(this.limitMs, 8) : this.limitMs;
  }
  private lastRun = new Map<string, number>();
  constructor(
    readonly limitMs = 3,
    private now: () => number = () => performance.now(),
  ) {
    if (!Number.isFinite(limitMs) || limitMs < 0)
      throw new Error("Invalid streaming budget");
  }
  beginFrame(): void {
    this.stats.usedMs = this.stats.overrunMs = this.stats.deferred = 0;
    this.stats.frames++;
  }
  get remainingMs(): number {
    return Math.max(0, this.effectiveLimitMs - this.stats.usedMs);
  }
  deadline(maxSliceMs: number): number {
    return this.now() + Math.min(maxSliceMs, this.remainingMs);
  }
  /** Bounded aging prevents optional work starving during sustained travel. */
  permit(stage: string, maxDelayFrames = 8): boolean {
    const last = this.lastRun.get(stage) ?? 0;
    if (this.remainingMs > 0 || this.stats.frames - last >= maxDelayFrames) {
      this.lastRun.set(stage, this.stats.frames);
      return true;
    }
    this.stats.deferred++;
    return false;
  }
  charge(startedAt: number): void {
    this.stats.usedMs += Math.max(0, this.now() - startedAt);
    this.stats.overrunMs = Math.max(
      0,
      this.stats.usedMs - this.effectiveLimitMs,
    );
  }
  report(): void {
    profiler.setCounter("streaming.shared.limitMs", this.effectiveLimitMs);
    profiler.setCounter("streaming.shared.usedMs", this.stats.usedMs);
    profiler.setCounter("streaming.shared.overrunMs", this.stats.overrunMs);
    profiler.setCounter("streaming.shared.deferred", this.stats.deferred);
  }
}
