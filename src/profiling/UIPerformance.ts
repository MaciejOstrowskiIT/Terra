import { RingBuffer, distribution } from "./RingBuffer";

interface UIEntry {
  calls: number;
  total: number;
  max: number;
  samples: RingBuffer<number>;
}
/** Opt-in CPU measurements; React rendering is separate from adapter wall time. */
export class UIPerformance {
  enabled = false;
  private entries = new Map<string, UIEntry>();
  private counters = new Map<string, number>();
  private started = 0;
  private stopped = 0;
  constructor(private now: () => number = () => performance.now()) {}
  start(): void {
    this.clear();
    this.enabled = true;
    this.started = this.now();
  }
  stop(): void {
    if (!this.enabled) return;
    this.stopped = this.now();
    this.enabled = false;
  }
  clear(): void {
    this.entries.clear();
    this.counters.clear();
    this.started = this.now();
    this.stopped = this.started;
  }
  count(name: string, amount = 1): void {
    if (
      !this.enabled ||
      (!this.counters.has(name) && this.counters.size >= 128)
    )
      return;
    this.counters.set(name, (this.counters.get(name) ?? 0) + amount);
  }
  record(name: string, milliseconds: number): void {
    if (!this.enabled || !Number.isFinite(milliseconds) || milliseconds < 0)
      return;
    let entry = this.entries.get(name);
    if (!entry) {
      if (this.entries.size >= 96) return;
      entry = { calls: 0, total: 0, max: 0, samples: new RingBuffer(256) };
      this.entries.set(name, entry);
    }
    entry.calls++;
    entry.total += milliseconds;
    entry.max = Math.max(entry.max, milliseconds);
    entry.samples.push(milliseconds);
  }
  measure<T>(name: string, operation: () => T): T {
    if (!this.enabled) return operation();
    const start = this.now();
    try {
      return operation();
    } finally {
      this.record(name, this.now() - start);
    }
  }
  instrument(target: object, method: string, name: string): () => void {
    const object = target as Record<string, unknown>,
      original = object[method];
    if (typeof original !== "function") return () => {};
    const owned = Object.hasOwn(object, method);
    const owner = this;
    const wrapped = function (this: unknown, ...args: unknown[]) {
      if (!owner.enabled) return Reflect.apply(original, this, args);
      const start = owner.now();
      try {
        return Reflect.apply(original, this, args);
      } finally {
        owner.record(name, owner.now() - start);
      }
    };
    object[method] = wrapped;
    return () => {
      if (object[method] === wrapped) {
        if (owned) object[method] = original;
        else delete object[method];
      }
    };
  }
  snapshot() {
    return {
      recording: this.enabled,
      elapsedMs: Math.max(
        0,
        (this.enabled ? this.now() : this.stopped) - this.started,
      ),
      reactTimingAvailable: import.meta.env.DEV,
      notes:
        "Adapter wall time includes synchronous React work. React actualDuration is render CPU only (development/profiling React builds), not browser layout/paint or GPU. Nested rows overlap; do not sum. p95 uses last 256 calls; totals use entire capture. Diagnostic UI is excluded.",
      rows: [...this.entries]
        .map(([name, entry]) => ({
          name,
          calls: entry.calls,
          totalMs: entry.total,
          meanMs: entry.total / entry.calls,
          maxMs: entry.max,
          p95Ms: distribution(entry.samples.all()).p95,
        }))
        .sort((a, b) => b.totalMs - a.totalMs),
      counters: Object.fromEntries(this.counters),
    };
  }
}
export const uiPerformance = new UIPerformance();
