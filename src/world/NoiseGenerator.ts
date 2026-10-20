import { createNoise2D } from "simplex-noise";
import { seededRandom } from "../utils/SeededRandom";

export class NoiseGenerator {
  readonly sample: (x: number, z: number) => number;
  constructor(seed: string) {
    this.sample = createNoise2D(seededRandom(seed));
  }
  fbm(
    x: number,
    z: number,
    octaves = 5,
    lacunarity = 2.04,
    persistence = 0.48,
  ): number {
    let sum = 0,
      amplitude = 1,
      total = 0;
    for (let i = 0; i < octaves; i++) {
      sum += this.sample(x, z) * amplitude;
      total += amplitude;
      amplitude *= persistence;
      x *= lacunarity;
      z *= lacunarity;
    }
    return sum / total;
  }
}
