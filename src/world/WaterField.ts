import type { HydroSample } from "./RiverHydrology";
import type { WaterSample } from "./RegionalHydrology";

export type WaterFieldSample = WaterSample & Partial<HydroSample>;
export const WATER_CLEARANCE = 0.025;

/** World-aligned, bounded, lazy vertex field. Mesh clipping, terrain vertices
 * and swimming interpolate the same triangle (including its dry corners).
 * Blocks hold 8x8 vertices; gameplay queries never generate a whole chunk. */
export class WaterField {
  readonly step = 2;
  readonly maxBlocks = 256;
  private blocks = new Map<string, (WaterFieldSample | undefined)[]>();
  constructor(
    private source: (x: number, z: number) => WaterFieldSample,
    private sea: number,
  ) {}

  get cachedBlocks(): number {
    return this.blocks.size;
  }
  vertex(ix: number, iz: number): WaterFieldSample {
    const bx = Math.floor(ix / 8),
      bz = Math.floor(iz / 8),
      key = `${bx},${bz}`;
    let block = this.blocks.get(key);
    if (!block) {
      block = new Array<WaterFieldSample | undefined>(64);
      this.blocks.set(key, block);
      if (this.blocks.size > this.maxBlocks)
        this.blocks.delete(this.blocks.keys().next().value!);
    }
    const index = (iz - bz * 8) * 8 + ix - bx * 8;
    let s = block[index];
    if (!s) {
      const raw = this.source(ix * this.step, iz * this.step);
      s = {
        ...raw,
        height: Math.fround(raw.height),
        level:
          Math.abs(raw.level - this.sea) < 1e-6
            ? this.sea
            : Math.fround(raw.level),
        shore: Math.max(-10000, Math.min(10000, raw.shore)),
        flowX: Math.fround(raw.flowX ?? 0),
        flowZ: Math.fround(raw.flowZ ?? 0),
      };
      block[index] = s;
    }
    return s;
  }

  sample(x: number, z: number): WaterFieldSample {
    const ix = Math.floor(x / this.step),
      iz = Math.floor(z / this.step);
    const u = x / this.step - ix,
      v = z / this.step - iz;
    let a: WaterFieldSample,
      b: WaterFieldSample,
      c: WaterFieldSample,
      wa: number,
      wb: number,
      wc: number;
    if (u + v <= 1) {
      a = this.vertex(ix, iz);
      b = this.vertex(ix, iz + 1);
      c = this.vertex(ix + 1, iz);
      wa = 1 - u - v;
      wb = v;
      wc = u;
    } else {
      a = this.vertex(ix + 1, iz);
      b = this.vertex(ix, iz + 1);
      c = this.vertex(ix + 1, iz + 1);
      wa = 1 - v;
      wb = 1 - u;
      wc = u + v - 1;
    }
    const blend = (key: "height" | "level" | "shore" | "wetland") =>
      a[key] * wa + b[key] * wb + c[key] * wc;
    const height = blend("height"),
      level = blend("level"),
      signed = blend("shore");
    const sa = wa * Math.max(0, -a.shore),
      sb = wb * Math.max(0, -b.shore),
      sc = wc * Math.max(0, -c.shore);
    const selected =
      sa + sb + sc > 0
        ? sa >= sb && sa >= sc
          ? a
          : sb >= sc
            ? b
            : c
        : wa >= wb && wa >= wc
          ? a
          : wb >= wc
            ? b
            : c;
    return {
      ...selected,
      height,
      level,
      shore:
        level > this.sea
          ? Math.max(signed, WATER_CLEARANCE - (level - height))
          : signed,
      wetland: blend("wetland"),
      flowX: (a.flowX ?? 0) * wa + (b.flowX ?? 0) * wb + (c.flowX ?? 0) * wc,
      flowZ: (a.flowZ ?? 0) * wa + (b.flowZ ?? 0) * wb + (c.flowZ ?? 0) * wc,
    };
  }
}
