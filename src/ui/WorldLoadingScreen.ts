import type { WebGPURenderer, Vector3 } from "three/webgpu";
import type { World } from "../world/World";
import type { RenderPreparation } from "../core/RenderPreparation";
import {
  StartupReadiness,
  type StartupProgress,
} from "../core/StartupReadiness";

/** Shared client presentation gate. Does not pause or change server simulation. */
export class WorldLoadingScreen {
  private gate = new StartupReadiness();
  private epoch = 0;
  private gpu: "waiting" | "pending" | "ready" = "waiting";
  private lastText = "";
  private disposed = false;
  private failure = "";
  private startedAt = 0;
  get ready(): boolean {
    return this.gate.ready;
  }
  begin(): void {
    this.startedAt = performance.now();
    this.disposed = false;
    this.failure = "";
    this.epoch++;
    this.gate.reset();
    this.gpu = "waiting";
    this.lastText = "";
    document.body.classList.add("world-loading");
    const root = document.getElementById("loading");
    root?.classList.remove("hidden", "recoverable-error");
    root?.setAttribute("aria-hidden", "false");
    root?.setAttribute("role", "status");
    root?.setAttribute("aria-live", "polite");
    this.text(
      "Preparing your world",
      "Loading terrain, vegetation and safe ground…",
    );
  }
  private text(title: string, detail: string): void {
    const key = title + detail;
    if (key === this.lastText) return;
    this.lastText = key;
    const root = document.getElementById("loading");
    const h = root?.querySelector("h2"),
      p = root?.querySelector("p");
    if (h) h.textContent = title;
    if (p) p.textContent = detail;
  }
  fail(detail: string): void {
    if (this.disposed || this.ready) return;
    this.failure = detail;
    this.epoch++;
    this.text("Unable to prepare the world", detail);
  }
  /** Call only after a successful render, including async rendering in multiplayer. */
  afterRender(
    world: World,
    preparation: RenderPreparation,
    renderer: WebGPURenderer,
    position: Vector3,
    ground: boolean,
    frameMs: number,
    workMs: number,
  ): boolean {
    if (this.disposed) return false;
    if (this.ready) return true;
    if (this.failure) return false;
    if (world.chunks.lastError) {
      this.fail(world.chunks.lastError);
      return false;
    }
    const terrain = world.chunks.startupProgress;
    const landscape = world.distant.startupProgress(position);
    const progress: StartupProgress = {
      ground,
      terrain,
      landscape,
      pending:
        world.chunks.startupPending +
        preparation.pendingFor(world.chunks.isStartupMesh),
    };
    const complete =
      ground &&
      terrain.total > 0 &&
      terrain.loaded === terrain.total &&
      landscape.total > 0 &&
      landscape.loaded === landscape.total &&
      !progress.pending;
    if (!complete) {
      if (this.gpu !== "waiting") this.epoch++;
      this.gpu = "waiting";
    } else if (this.gpu === "waiting") {
      this.gpu = "pending";
      const epoch = ++this.epoch;
      // Native WebGPU fence confirms uploads and first-frame GPU work completed.
      // WebGL has no async queue fence here; render completion is its fallback.
      const backend = renderer.backend as unknown as {
        device?: { queue: { onSubmittedWorkDone(): Promise<void> } };
      };
      const fence =
        backend.device?.queue.onSubmittedWorkDone() ?? Promise.resolve();
      void fence.then(
        () => {
          if (this.epoch === epoch && this.gpu === "pending")
            this.gpu = "ready";
        },
        (error: unknown) => {
          if (this.epoch === epoch)
            this.fail(
              `Graphics initialization failed: ${String(error)}. Reload to retry.`,
            );
        },
      );
    }
    const ready = this.gate.observe(
      progress,
      frameMs,
      workMs,
      this.gpu === "ready",
    );
    const detail = !ground
      ? "Preparing safe ground and collisions…"
      : terrain.loaded < terrain.total
        ? `Terrain and vegetation · ${terrain.loaded} / ${terrain.total} areas ready`
        : landscape.loaded < landscape.total
          ? `Nearby landscape · ${landscape.loaded} / ${landscape.total} areas ready`
          : progress.pending
            ? `Preparing vegetation, materials and transitions · ${progress.pending} tasks remaining`
            : this.gpu !== "ready"
              ? "Finishing the first frame on your graphics device…"
              : `Checking frame stability · ${this.gate.stableFrames} / 16`;
    this.text("Preparing your world", detail);
    if (ready) {
      world.chunks.startupLoading = false;
      performance.measure("terra.worldReady", {
        start: this.startedAt,
        end: performance.now(),
      });
      const root = document.getElementById("loading");
      if (root)
        root.dataset.startupReport = JSON.stringify({
          elapsedMs: performance.now() - this.startedAt,
          navigationMs: performance.now(),
          frameMs,
          workMs,
          firstView: terrain,
          backgroundQueued: world.chunks.queued,
          cache: world.chunks.cacheStats,
          horizonCache: world.distant.cacheStats,
          preparation: preparation.stats,
        });
      root?.classList.add("hidden");
      root?.setAttribute("aria-hidden", "true");
      document.body.classList.remove("world-loading");
    }
    return ready;
  }
  dispose(): void {
    this.disposed = true;
    this.epoch++;
    document.body.classList.remove("world-loading");
  }
}
