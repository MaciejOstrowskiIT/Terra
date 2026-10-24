export interface StartupProgress {
  ground: boolean;
  terrain: { loaded: number; total: number };
  landscape: { loaded: number; total: number };
  pending: number;
}

/** Evidence from completed render frames, never a countdown or an FPS target. */
export class StartupReadiness {
  ready = false;
  stableFrames = 0;
  private samples: number[] = [];
  reset(): void {
    this.ready = false;
    this.stableFrames = 0;
    this.samples.length = 0;
  }
  observe(
    progress: StartupProgress,
    frameMs: number,
    workMs: number,
    gpuReady: boolean,
  ): boolean {
    if (this.ready) return true;
    const complete =
      progress.ground &&
      progress.terrain.total > 0 &&
      progress.terrain.loaded === progress.terrain.total &&
      progress.landscape.total > 0 &&
      progress.landscape.loaded === progress.landscape.total &&
      progress.pending === 0;
    const previous = [...this.samples].sort((a, b) => a - b);
    const typical = previous[Math.floor(previous.length / 2)] ?? frameMs;
    this.samples.push(frameMs);
    if (this.samples.length > 32) this.samples.shift();
    // Relative to this device: a stable 30 FPS phone must also be able to enter.
    const stable =
      Number.isFinite(frameMs) &&
      Number.isFinite(workMs) &&
      frameMs > 0 &&
      frameMs <= Math.max(50, typical * 2) &&
      workMs <= Math.max(32, typical * 2);
    this.stableFrames =
      complete && gpuReady && stable ? this.stableFrames + 1 : 0;
    this.ready = this.stableFrames >= 16;
    return this.ready;
  }
}
