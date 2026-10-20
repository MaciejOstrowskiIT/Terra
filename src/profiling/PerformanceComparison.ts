import { distribution, type Distribution } from "./RingBuffer";
export interface ComparisonSample {
  interval: number;
  cpu: number;
  draws: number;
  triangles: number;
  heap: number | null;
  queued: number;
}
export interface ComparisonResult {
  feature: string;
  baseline: ComparisonSummary;
  test: ComparisonSummary;
  fpsDifference: number;
  drawDifference: number;
  triangleDifference: number;
  cpuDifference: number;
  memoryDifference: number | null;
  note: string;
}
interface ComparisonSummary {
  interval: Distribution;
  cpu: Distribution;
  draws: number;
  triangles: number;
  heap: number | null;
}
const summarize = (samples: ComparisonSample[]): ComparisonSummary => ({
  interval: distribution(samples.map((s) => s.interval)),
  cpu: distribution(samples.map((s) => s.cpu)),
  draws: samples.reduce((n, s) => n + s.draws, 0) / samples.length,
  triangles: samples.reduce((n, s) => n + s.triangles, 0) / samples.length,
  heap: samples.every((s) => s.heap !== null)
    ? samples.reduce((n, s) => n + s.heap!, 0) / samples.length
    : null,
});
/** Same fixed camera/paused simulation is supplied by the engine adapter. */
export class PerformanceComparison {
  phase: "idle" | "warmup baseline" | "baseline" | "warmup test" | "test" =
    "idle";
  result: ComparisonResult | null = null;
  error = "";
  duration = 8;
  path = false;
  private time = 0;
  private samples: ComparisonSample[][] = [[], []];
  private feature = "";
  private teardown: (() => void) | null = null;
  onTest: (feature: string) => void = () => {};
  start(feature: string, teardown: () => void): void {
    if (this.phase !== "idle") throw new Error("Comparison already running");
    this.feature = feature;
    this.teardown = teardown;
    this.phase = "warmup baseline";
    this.time = 0;
    this.samples = [[], []];
    this.error = "";
    this.result = null;
  }
  get progress(): string {
    return this.phase === "idle"
      ? "Idle"
      : `${this.phase} · ${this.time.toFixed(1)} / ${this.phase.startsWith("warmup") ? 2 : this.duration} s`;
  }
  get elapsed(): number {
    return this.time;
  }
  sample(delta: number, sample: ComparisonSample): void {
    if (this.phase === "idle") return;
    this.time += Math.max(0, delta);
    if (this.phase.startsWith("warmup")) {
      if (this.time > 30 && sample.queued > 0) {
        this.cancel("Streaming did not settle; retry after chunks load.");
        return;
      }
      if (this.time >= 2 && sample.queued === 0) {
        this.phase = this.phase === "warmup baseline" ? "baseline" : "test";
        this.time = 0;
      }
      return;
    }
    if (this.samples[this.phase === "baseline" ? 0 : 1].length < 7200)
      this.samples[this.phase === "baseline" ? 0 : 1].push({ ...sample });
    if (this.time < this.duration) return;
    if (this.phase === "baseline") {
      this.phase = "warmup test";
      this.time = 0;
      try {
        this.onTest(this.feature);
      } catch (error) {
        this.cancel(String(error));
      }
      return;
    }
    try {
      const baseline = summarize(this.samples[0]),
        test = summarize(this.samples[1]);
      this.result = {
        feature: this.feature,
        baseline,
        test,
        fpsDifference: test.interval.fps - baseline.interval.fps,
        drawDifference: test.draws - baseline.draws,
        triangleDifference: test.triangles - baseline.triangles,
        cpuDifference: test.cpu.average - baseline.cpu.average,
        memoryDifference:
          baseline.heap !== null && test.heap !== null
            ? test.heap - baseline.heap
            : null,
        note: "Observed sequential A/B correlation, not isolated per-object GPU cost. 2 s warmup each phase, paused simulation, fixed resolution/camera. Heap is browser-wide and GC-sensitive.",
      };
    } finally {
      this.cancel();
    }
  }
  cancel(error = ""): void {
    try {
      this.teardown?.();
    } finally {
      this.teardown = null;
      this.phase = "idle";
      this.time = 0;
      this.error = error;
    }
  }
}
