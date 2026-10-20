import { NoiseGenerator } from "./NoiseGenerator";
import { lerp, smoothstep } from "../utils/MathUtils";
import type { WorldConfig } from "./types";
export interface GeographicFields {
  height: number;
  continentalness: number;
  erosion: number;
  peaks: number;
  plateau: number;
}
/** All coordinates are world-space; no chunk-local randomness enters geographic fields. */
export class MacroTerrain {
  private noise: NoiseGenerator;
  private climateNoise: NoiseGenerator;
  constructor(readonly config: WorldConfig) {
    this.noise = new NoiseGenerator(config.seed + ":geography:v2");
    this.climateNoise = new NoiseGenerator(config.seed + ":macroclimate:v2");
  }
  fields(x: number, z: number): GeographicFields {
    const c = this.config,
      k = c.frequency / 0.0013,
      n = this.noise;
    x *= k;
    z *= k;
    const wx = x + n.sample(x * 0.00019 + 72, z * 0.00019) * 720,
      wz = z + n.sample(x * 0.00019, z * 0.00019 - 36) * 720;
    const continent = n.fbm(
        wx * 0.000145,
        wz * 0.000145,
        4,
        c.lacunarity,
        c.persistence,
      ),
      erosion = n.fbm(wx * 0.00038 + 117, wz * 0.00038 - 281, 3);
    const range = 1 - Math.abs(n.fbm(wx * 0.00065 - 19, wz * 0.00023 + 63, 3)),
      uplift = smoothstep(
        -0.18,
        0.36,
        n.fbm(wx * 0.00024 - 80, wz * 0.00024 + 91, 3),
      );
    const land = smoothstep(-0.19, 0.13, continent),
      valleys = Math.pow(Math.max(0, range), 3.5) * uplift;
    const hills =
        n.fbm(wx * 0.0011, wz * 0.0011, 4, c.lacunarity, c.persistence) * 0.065,
      plateau = smoothstep(0.02, 0.35, erosion) * (1 - uplift * 0.7);
    let h =
      c.seaLevel +
      c.heightScale *
        c.amplitude *
        (continent * 1.05 +
          0.075 +
          land * (valleys * 0.88 + hills + 0.1 * plateau));
    const terrace = 28 * c.amplitude,
      step = Math.floor((h - c.seaLevel) / terrace),
      fraction = (h - c.seaLevel) / terrace - step;
    h = lerp(
      h,
      c.seaLevel + (step + smoothstep(0.12, 0.88, fraction)) * terrace,
      plateau * 0.5,
    );
    const coast = 1 - smoothstep(4, 24, Math.abs(h - c.seaLevel)),
      rocky = smoothstep(0.02, 0.4, n.sample(wx * 0.0005 + 82, wz * 0.0005));
    h = lerp(
      h,
      c.seaLevel + (h - c.seaLevel) * (0.55 + rocky * 0.7),
      coast * 0.65,
    );
    return {
      height: h,
      continentalness: continent,
      erosion,
      peaks: valleys,
      plateau,
    };
  }
  height(x: number, z: number): number {
    return this.fields(x, z).height;
  }
  climate(
    x: number,
    z: number,
    height: number,
  ): { temperature: number; moisture: number } {
    const n = this.climateNoise,
      k = this.config.frequency / 0.0013,
      altitude =
        Math.max(0, height - this.config.seaLevel) /
        Math.max(1, this.config.heightScale);
    return {
      temperature: Math.max(
        0,
        Math.min(
          1,
          0.55 +
            n.fbm(x * k * 0.00018 + 32, z * k * 0.00018, 3) * 0.4 +
            Math.sin((z * k) / 16000) * 0.18 -
            altitude * 0.38,
        ),
      ),
      moisture: Math.max(
        0,
        Math.min(
          1,
          0.51 + n.fbm(x * k * 0.00025 - 86, z * k * 0.00025 + 27, 3) * 0.5,
        ),
      ),
    };
  }
}
