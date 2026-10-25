import { lerp, smoothstep } from "../utils/MathUtils";
import { NoiseGenerator } from "./NoiseGenerator";
import type { MacroTerrain } from "./MacroTerrain";
import type { RegionalHydrology, WaterSample } from "./RegionalHydrology";
import type { BiomeSample } from "./WorldGenerator";
import type { BiomeName } from "./types";
type RGB = [number, number, number];
export const biomeColors: Record<BiomeName, RGB> = {
  Grasslands: [0.115, 0.255, 0.035],
  Forest: [0.08, 0.2, 0.09],
  "Pine Forest": [0.055, 0.135, 0.105],
  "Autumn Forest": [0.32, 0.25, 0.085],
  Desert: [0.58, 0.45, 0.26],
  Mountains: [0.29, 0.3, 0.27],
  "Snowy mountains": [0.83, 0.89, 0.88],
  Tundra: [0.34, 0.36, 0.24],
  Swamp: [0.16, 0.21, 0.105],
  Beaches: [0.65, 0.56, 0.36],
  Ocean: [0.2, 0.29, 0.25],
};
const blend = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
export class ContinentalBiomes {
  private noise: NoiseGenerator;
  constructor(
    private base: MacroTerrain,
    private hydro: RegionalHydrology,
    private waterContext?: (x: number, z: number) => WaterSample,
  ) {
    this.noise = new NoiseGenerator(base.config.seed + ":ground:v2");
  }
  sample(
    x: number,
    z: number,
    height: number,
    slope: number,
    water?: WaterSample,
  ): BiomeSample {
    const c = this.base.config,
      climate = this.base.climate(x, z, height),
      context =
        water ?? this.waterContext?.(x, z) ?? this.hydro.sample(x, z, height),
      alt = (height - c.seaLevel) / Math.max(1, c.heightScale);
    const temperature = climate.temperature,
      moisture = Math.min(1, climate.moisture + context.wetland * 0.2);
    const forest =
      smoothstep(0.4, 0.64, moisture) *
      (1 - smoothstep(0.5, 0.85, alt)) *
      (1 - smoothstep(0.65, 1.4, slope));
    const pine = 1 - smoothstep(0.3, 0.49, temperature),
      autumn = (1 - smoothstep(0.44, 0.57, temperature)) * (1 - pine),
      desert =
        smoothstep(0.54, 0.72, temperature) *
        (1 - smoothstep(0.35, 0.46, moisture));
    const mountain = Math.max(
        smoothstep(0.46, 0.95, alt),
        smoothstep(0.55, 1.25, slope),
      ),
      snow =
        smoothstep(0.62 + temperature * 0.35, 0.85 + temperature * 0.35, alt) *
        (1 - smoothstep(1, 1.8, slope));
    const tundra =
        (1 - smoothstep(0.26, 0.4, temperature)) * (1 - forest * 0.5),
      swamp =
        context.wetland *
        smoothstep(0.54, 0.74, moisture) *
        (1 - smoothstep(0.35, 0.7, alt));
    const beach =
      (1 - smoothstep(2, 11, height - c.seaLevel)) *
      (1 - smoothstep(0.3, 0.9, slope));
    let color = blend(biomeColors.Grasslands, biomeColors.Forest, forest);
    color = blend(color, biomeColors["Pine Forest"], pine * forest);
    color = blend(color, biomeColors["Autumn Forest"], autumn * forest);
    color = blend(color, biomeColors.Desert, smoothstep(0.05, 0.42, desert));
    color = blend(color, biomeColors.Tundra, tundra);
    color = blend(color, biomeColors.Swamp, swamp);
    color = blend(
      color,
      biomeColors["Snowy mountains"],
      smoothstep(0.3, 0.6, mountain),
    );
    color = blend(color, biomeColors.Mountains, smoothstep(1.0, 1.7, slope));
    color = blend(color, biomeColors["Snowy mountains"], snow);
    color = blend(color, biomeColors.Beaches, smoothstep(0.08, 0.55, beach));
    const riverBank = 1 - smoothstep(3, 14, Math.abs(context.shore));
    color = blend(
      color,
      biomeColors.Beaches,
      riverBank * (1 - Math.max(snow, smoothstep(0.3, 0.6, mountain))),
    );
    const dirt = smoothstep(0.28, 0.65, slope) * (1 - mountain) * 0.25;
    color = blend(color, [0.28, 0.22, 0.14], dirt);
    const variation = this.noise.sample(x * 0.018, z * 0.018) * 0.018;
    color = [
      Math.max(0, color[0] + variation),
      Math.max(0, color[1] + variation),
      Math.max(0, color[2] + variation),
    ];
    let name: BiomeName = "Grasslands";
    if (forest > 0.45)
      name =
        pine > 0.5 ? "Pine Forest" : autumn > 0.42 ? "Autumn Forest" : "Forest";
    if (desert > 0.42) name = "Desert";
    if (tundra > 0.5) name = "Tundra";
    if (swamp > 0.4) name = "Swamp";
    if (mountain > 0.6) name = "Mountains";
    if (snow > 0.4) name = "Snowy mountains";
    if (beach > 0.55) name = "Beaches";
    if (height < c.seaLevel) name = "Ocean";
    const grass =
      (1 - smoothstep(0, 0.42, desert)) *
      (1 - smoothstep(0.2, 0.6, mountain)) *
      (1 - smoothstep(0.05, 0.35, snow)) *
      (1 - smoothstep(0.1, 0.5, beach)) *
      smoothstep(4, 14, context.shore) *
      smoothstep(0.15, 1.5, height - Math.max(c.seaLevel, context.level)) *
      (1 - smoothstep(0.4, 0.85, slope)) *
      (1 - tundra * 0.8) *
      (1 - swamp * 0.5);
    return {
      name,
      color,
      forest,
      snow,
      temperature,
      moisture,
      wetland: swamp,
      grass,
    };
  }
}
