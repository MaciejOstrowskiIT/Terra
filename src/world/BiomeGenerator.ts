import { isBlankSeed } from "./SandboxSeed";
import { lerp, smoothstep } from "../utils/MathUtils";
import { NoiseGenerator } from "./NoiseGenerator";
import type { BiomeName, WorldConfig } from "./types";

type RGB = [number, number, number];
const palettes: Record<string, RGB> = {
  grass: [0.13, 0.255, 0.065],
  forest: [0.055, 0.14, 0.065],
  sand: [0.56, 0.44, 0.25],
  rock: [0.19, 0.215, 0.18],
  snow: [0.87, 0.91, 0.88],
  beach: [0.62, 0.55, 0.34],
};
const blend = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

export class BiomeGenerator {
  private climate: NoiseGenerator;
  constructor(private config: WorldConfig) {
    this.climate = new NoiseGenerator(config.seed + ":climate");
  }
  sample(
    x: number,
    z: number,
    height: number,
    slope: number,
  ): {
    name: BiomeName;
    color: RGB;
    forest: number;
    snow: number;
    grass?: number;
  } {
    if (isBlankSeed(this.config.seed))
      return {
        name: "Grasslands",
        color: [0.18, 0.22, 0.18],
        forest: 0,
        snow: 0,
        grass: 0,
      };
    const altitude = (height - this.config.seaLevel) / this.config.heightScale;
    const temperature =
      this.climate.fbm(x * 0.00042 + 50, z * 0.00042, 3) * 0.5 +
      0.5 -
      altitude * 0.35;
    const moisture =
      this.climate.fbm(x * 0.00067 - 180, z * 0.00067 + 90, 3) * 0.5 + 0.5;
    const forest =
      smoothstep(0.41, 0.64, moisture) * (1 - smoothstep(0.42, 0.66, altitude));
    const desert =
      smoothstep(0.5, 0.7, temperature) *
      (1 - smoothstep(0.34, 0.48, moisture));
    const mountain = Math.max(
      smoothstep(0.45, 0.8, altitude),
      smoothstep(0.75, 1.7, slope),
    );
    const snow =
      smoothstep(
        0.56 + temperature * 0.28,
        0.78 + temperature * 0.28,
        altitude,
      ) *
      (1 - smoothstep(0.85, 1.9, slope));
    const beach = 1 - smoothstep(2, 10, height - this.config.seaLevel);
    let color = blend(palettes.grass, palettes.forest, forest);
    color = blend(color, palettes.sand, smoothstep(0.05, 0.45, desert));
    color = blend(color, palettes.snow, smoothstep(0.25, 0.5, mountain));
    color = blend(color, palettes.rock, smoothstep(1, 1.7, slope));
    color = blend(color, palettes.snow, snow);
    color = blend(color, palettes.beach, smoothstep(0.08, 0.5, beach));
    const variation = this.climate.sample(x * 0.025, z * 0.025) * 0.035;
    color = color.map((c) => Math.max(0, c + variation)) as RGB;
    let name: BiomeName = "Grasslands";
    if (forest > 0.45) name = "Forest";
    if (desert > 0.45) name = "Desert";
    if (mountain > 0.5) name = "Mountains";
    if (snow > 0.45) name = "Snowy mountains";
    if (beach > 0.5) name = "Beaches";
    if (height < this.config.seaLevel) name = "Ocean";
    const grass =
      (1 - smoothstep(0.15, 0.45, desert)) *
      (1 - smoothstep(0.15, 0.5, mountain)) *
      (1 - smoothstep(0.05, 0.4, snow)) *
      (1 - smoothstep(0.1, 0.5, beach)) *
      (1 - smoothstep(0.4, 0.85, slope));
    return { name, color, forest, snow, grass };
  }
}
