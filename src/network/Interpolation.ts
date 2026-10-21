import type { Pose } from "./Protocol";
export class InterpolationBuffer {
  private samples: { time: number; pose: Pose }[] = [];
  constructor(readonly delay = 120) {}
  push(pose: Pose, time: number): void {
    const last = this.samples.at(-1);
    if (last && pose.tick <= last.pose.tick) return;
    if (
      last &&
      Math.hypot(
        pose.x - last.pose.x,
        pose.y - last.pose.y,
        pose.z - last.pose.z,
      ) > 20
    )
      this.samples.length = 0;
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
      ...b.pose,
      x: mix(a.pose.x, b.pose.x),
      y: mix(a.pose.y, b.pose.y),
      z: mix(a.pose.z, b.pose.z),
      yaw,
    };
  }
}
