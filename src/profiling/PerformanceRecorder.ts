import type { PerformanceProfiler } from "./PerformanceProfiler";
import { uiPerformance } from "./UIPerformance";
export class PerformanceRecorder {
  constructor(
    private profiler: PerformanceProfiler,
    private context: () => Record<string, unknown>,
  ) {}
  json(): string {
    return JSON.stringify(
      {
        format: "terra-performance",
        version: 1,
        createdAt: new Date().toISOString(),
        ...this.context(),
        metricNotes: {
          cpu: "Measured entire main-thread frame callback, inclusive of instrumentation; nested zones overlap.",
          gpu: "Sampled render-pass sum, asynchronously resolved; GPU sample frame ID is separate.",
          scene:
            "Static complexity and attached-resource byte estimates, not per-object GPU milliseconds or total VRAM.",
          workers:
            "Worker computation wall duration separate from queue+transfer/task latency.",
          heap: "Browser-provided JS heap, not exclusively this game; null if unavailable.",
        },
        frames: this.profiler.frames.all(),
        systems: this.profiler.zoneStats(),
        ui: uiPerformance.snapshot(),
        workers: this.profiler.workers.all(),
        counters: Object.fromEntries(this.profiler.counters),
        events: this.profiler.events.all(),
      },
      null,
      2,
    );
  }
  csv(): string {
    const frames = this.profiler.frames.all(),
      zones = [...new Set(frames.flatMap((f) => Object.keys(f.zones)))].sort();
    const quote = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const header = [
      "frame",
      "time_ms",
      "interval_ms",
      "cpu_callback_ms",
      "gpu_sample_ms",
      "gpu_frame",
      "draws",
      "triangles",
      "objects",
      "chunks",
      "queued",
      "heap_bytes",
      ...zones.map((z) => `${z}_inclusive_ms`),
    ];
    return [
      header.map(quote).join(","),
      ...frames.map((f) =>
        [
          f.id,
          f.time,
          f.interval,
          f.cpu,
          f.gpu,
          f.gpuFrame,
          f.draws,
          f.triangles,
          f.objects,
          f.chunks,
          f.queued,
          f.heap,
          ...zones.map((z) => f.zones[z] ?? 0),
        ]
          .map(quote)
          .join(","),
      ),
    ].join("\r\n");
  }
  download(type: "json" | "csv"): void {
    const blob = new Blob([type === "json" ? this.json() : this.csv()], {
        type: type === "json" ? "application/json" : "text/csv;charset=utf-8",
      }),
      url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = `terra-profile-${Date.now()}.${type}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
