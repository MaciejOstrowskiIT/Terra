/** Development application-message delay. FIFO preserves WebSocket ordering. */
export class MessageScheduler {
  readonly settings = { latencyMs: 0, jitterMs: 0, inputLossPercent: 0 };
  private queue: { due: number; run: () => void }[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private serial = 0;
  dropped = 0;
  constructor(
    readonly enabled: boolean,
    private clock = () => performance.now(),
    readonly capacity = 256,
  ) {}
  get size(): number {
    return this.queue.length;
  }
  schedule(run: () => void, input = false): boolean {
    if (!this.enabled) {
      run();
      return true;
    }
    const sample = Math.abs(Math.sin(++this.serial * 12.9898) * 43758.5453) % 1;
    if (input && sample * 100 < this.settings.inputLossPercent) {
      this.dropped++;
      return false;
    }
    const delay = Math.max(
      0,
      Math.min(
        2000,
        this.settings.latencyMs + (sample * 2 - 1) * this.settings.jitterMs,
      ),
    );
    if (!delay && !this.queue.length) {
      run();
      return true;
    }
    if (this.queue.length >= this.capacity)
      throw new Error("Network simulation queue full; reduce delay");
    this.queue.push({
      due: Math.max(this.clock() + delay, this.queue.at(-1)?.due ?? 0),
      run,
    });
    this.arm();
    return true;
  }
  flush(): void {
    const now = this.clock();
    while (this.queue.length && this.queue[0].due <= now)
      this.queue.shift()!.run();
  }
  private arm(): void {
    if (this.timer || !this.queue.length) return;
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        this.flush();
        this.arm();
      },
      Math.max(0, this.queue[0].due - this.clock()),
    );
  }
  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.queue.length = 0;
  }
}
