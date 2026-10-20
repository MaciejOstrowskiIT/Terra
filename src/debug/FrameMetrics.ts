/** Wall-clock frame intervals: never use the capped simulation delta for FPS. */
export class FrameMetrics {
  private samples: number[] = [];
  private cursor = 0;
  record(milliseconds: number): void {
    if (this.samples.length < 1200) this.samples.push(milliseconds);
    else {
      this.samples[this.cursor] = milliseconds;
      this.cursor = (this.cursor + 1) % 1200;
    }
  }
  reset(): void {
    this.samples = [];
    this.cursor = 0;
  }
  snapshot(): {
    fps: number;
    p95: number;
    max: number;
    hitches: number;
    samples: number;
  } {
    if (!this.samples.length)
      return { fps: 0, p95: 0, max: 0, hitches: 0, samples: 0 };
    const sorted = [...this.samples].sort((a, b) => a - b);
    return {
      fps:
        (1000 * sorted.length) / sorted.reduce((sum, value) => sum + value, 0),
      p95: sorted[
        Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))
      ],
      max: sorted[sorted.length - 1],
      hitches: sorted.filter((value) => value > 50).length,
      samples: sorted.length,
    };
  }
}
