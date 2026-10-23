/** Local presentation only. Slow recovery and a cooldown prevent oscillation. */
export class ForestQuality {
  value = 1;
  target = 1;
  private seconds = 0;
  private sum = 0;
  private count = 0;
  private stable = 0;
  private cooldown = 5;
  update(dt: number, targetMs: number, enabled: boolean): void {
    // Ignore tab suspension, shader compilation and loading stalls in quality decisions.
    if (dt <= 0 || dt > 0.5) return;
    this.value += (this.target - this.value) * Math.min(1, dt * 0.6);
    if (!enabled) {
      this.seconds = this.sum = this.count = this.stable = 0;
      return;
    }
    this.seconds += dt;
    this.sum += dt * 1000;
    this.count++;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.seconds < 2) return;
    const average = this.sum / this.count;
    this.seconds = this.sum = this.count = 0;
    if (this.cooldown > 0) return;
    if (average > targetMs * 1.12) {
      this.target = Math.max(0.2, this.target - 0.2);
      this.cooldown = 4;
      this.stable = 0;
    } else if (average < targetMs * 0.85) {
      this.stable += 2;
      if (this.stable >= 12) {
        this.target = Math.min(1, this.target + 0.1);
        this.cooldown = 4;
        this.stable = 0;
      }
    } else this.stable = 0;
  }
}
