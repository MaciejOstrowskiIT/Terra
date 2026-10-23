import type { Pose } from "./Protocol";
export class InterpolationBuffer {
  private samples: { time: number; pose: Pose }[] = [];
  private clockOffset: number | undefined;
  corrections = 0;
  extrapolations = 0;
  constructor(
    public delay = 120,
    private tickRate = 0,
    readonly maxExtrapolation = 80,
    readonly discontinuity = 20,
  ) {}
  get size(): number {
    return this.samples.length;
  }
  reset(): void {
    this.samples.length = 0;
    this.clockOffset = undefined;
  }
  push(pose: Pose, time: number): void {
    const last = this.samples.at(-1);
    if (last && pose.tick <= last.pose.tick) return;
    if (
      (last &&
        Math.hypot(
          pose.x - last.pose.x,
          pose.y - last.pose.y,
          pose.z - last.pose.z,
        ) > this.discontinuity) ||
      (last && pose.teleport !== last.pose.teleport)
    ) {
      this.reset();
      this.corrections++;
    }
    if (this.tickRate > 0) {
      const server = (pose.tick * 1000) / this.tickRate,
        candidate = time - server;
      if (this.clockOffset === undefined) this.clockOffset = candidate;
      else
        this.clockOffset +=
          Math.max(-10, Math.min(10, candidate - this.clockOffset)) * 0.05;
      time = server + this.clockOffset;
    }
    this.samples.push({ time, pose: { ...pose } });
    if (this.samples.length > 32) this.samples.shift();
  }
  sample(now: number): Pose | null {
    const time = now - this.delay;
    while (this.samples.length > 2 && this.samples[1].time < time)
      this.samples.shift();
    const a = this.samples[0],
      b = this.samples[1];
    if (!a) return null;
    if (!b) return { ...a.pose };
    if (time > b.time) {
      if(b.pose.health<=0 || ["Standing","Idle","Graze","Alert","Attack","Dead"].includes(b.pose.state))return {...b.pose};
      // Brief missing snapshots: bounded extrapolation, then hold the last pose.
      const span = Math.max(1, b.time - a.time),
        extra = Math.min(this.maxExtrapolation, time - b.time);
      const dx = b.pose.x - a.pose.x,
        dy = b.pose.y - a.pose.y,
        dz = b.pose.z - a.pose.z;
      const speed = (Math.hypot(dx, dy, dz) / span) * 1000,
        scale = (Math.min(1, 12 / Math.max(0.001, speed)) * extra) / span;
      this.extrapolations++;
      return {
        ...b.pose,
        x: b.pose.x + dx * scale,
        y: b.pose.y + dy * scale,
        z: b.pose.z + dz * scale,
      };
    }
    const t = Math.max(
      0,
      Math.min(1, (time - a.time) / Math.max(1, b.time - a.time)),
    );
    const mix = (x: number, y: number) => x + (y - x) * t;
    const yaw =
      a.pose.yaw +
      Math.atan2(
        Math.sin(b.pose.yaw - a.pose.yaw),
        Math.cos(b.pose.yaw - a.pose.yaw),
      ) *
        t;
    return {
      ...(t < 0.5 ? a.pose : b.pose),
      x: mix(a.pose.x, b.pose.x),
      y: mix(a.pose.y, b.pose.y),
      z: mix(a.pose.z, b.pose.z),
      yaw,
      pitch: mix(a.pose.pitch, b.pose.pitch),
      speed: mix(a.pose.speed??0,b.pose.speed??0),
    };
  }
}
