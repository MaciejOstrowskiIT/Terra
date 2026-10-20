import { TerrainGenerator } from "../world/TerrainGenerator";
import { ContinentalGenerator } from "../world/ContinentalGenerator";
import { biomeColors } from "../world/ContinentalBiomes";
import type { WorldConfig } from "../world/types";
self.onmessage = (
  event: MessageEvent<{
    config: WorldConfig;
    x: number;
    z: number;
    span: number;
  }>,
) => {
  try {
    const { config, x, z, span } = event.data,
      terrain = new TerrainGenerator(config),
      size = 128,
      pixels = new Uint8ClampedArray(size * size * 4);
    for (let iz = 0; iz < size; iz++)
      for (let ix = 0; ix < size; ix++) {
        const wx = x + (ix / (size - 1) - 0.5) * span,
          wz = z + (iz / (size - 1) - 0.5) * span,
          s =
            terrain.implementation instanceof ContinentalGenerator
              ? terrain.implementation.waterPoint(wx, wz)
              : null,
          h = s?.height ?? terrain.height(wx, wz),
          b = terrain.biomes.sample(wx, wz, h, 0),
          wet = h < (s && s.shore <= 0 ? s.level : config.seaLevel),
          c = wet ? [0.13, 0.37, 0.43] : biomeColors[b.name],
          shade = wet
            ? 1
            : 0.78 + Math.min(0.28, Math.max(0, h - config.seaLevel) / 450),
          i = (iz * size + ix) * 4;
        pixels[i] = Math.round(Math.sqrt(c[0]) * 255 * shade);
        pixels[i + 1] = Math.round(Math.sqrt(c[1]) * 255 * shade);
        pixels[i + 2] = Math.round(Math.sqrt(c[2]) * 255 * shade);
        pixels[i + 3] = 255;
      }
    self.postMessage({ pixels, size }, { transfer: [pixels.buffer] });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
