import type { WaterSample, Lake } from "./RegionalHydrology";
/** Water needs a containing bank, not merely a bed below a plane. In legacy
 * saves an invalid reach is dry; correcting it must never move saved terrain. */
export class WaterContainment {
  private lakes = new Map<string, number>();
  constructor(
    private sample: (x: number, z: number) => WaterSample,
    private sea: number,
    private naturalHeight?: (x: number, z: number) => number,
  ) {}
  resolve(s: WaterSample): WaterSample {
    if (s.level <= this.sea + 0.01 || s.shore > 0) return s;
    let margin = Infinity;
    if (s.river && s.bankAX !== undefined) {
      margin = Math.min(
        this.bank(s.bankAX, s.bankAZ!, s.level),
        this.bank(s.bankBX!, s.bankBZ!, s.level),
      );
    } else if (s.lake) margin = this.lake(s.lake);
    return margin >= 0 ? s : { ...s, shore: Math.max(s.shore, -margin + 0.01) };
  }
  private bank(x: number, z: number, level: number): number {
    // Carve-only drainage can legitimately cut a bank with another tributary.
    // Test the original ground here; testing that tributary's bed erased junctions.
    if (this.naturalHeight) return this.naturalHeight(x, z) - level;
    const s = this.sample(x, z);
    // A confluence or a lake outlet at the same elevation is also a valid edge.
    return s.shore <= 0 && Math.abs(s.level - level) < 0.08
      ? Math.max(0.02, s.height - level)
      : s.height - level;
  }
  private lake(l: Lake): number {
    const key = `${l.x},${l.z}`;
    const cached = this.lakes.get(key);
    if (cached !== undefined) return cached;
    let margin = Infinity;
    for (let i = 0; i < 32; i++) {
      const a = (i * Math.PI * 2) / 32,
        k =
          1 +
          0.05 * Math.sin(a * 5 + l.phase) +
          0.03 * Math.sin(a * 3 - l.phase);
      margin = Math.min(
        margin,
        this.bank(
          l.x + Math.cos(a) * l.rx * (k + 0.04),
          l.z + Math.sin(a) * l.rz * (k + 0.04),
          l.level,
        ),
      );
    }
    this.lakes.set(key, margin);
    if (this.lakes.size > 1024)
      this.lakes.delete(this.lakes.keys().next().value!);
    return margin;
  }
}
