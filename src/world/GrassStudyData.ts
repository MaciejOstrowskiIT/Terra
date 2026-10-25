import { seededRandom } from "../utils/SeededRandom";
import { NoiseGenerator } from "./NoiseGenerator";
export const GRASS_STUDY = { x: 8, z: -10, size: 40, capacity: 32000 };
export interface GrassSample {
  x: number;
  z: number;
  scale: number;
  yaw: number;
  tint: number;
  flower: boolean;
}
export function grassStudySamples(): GrassSample[] {
  const random = seededRandom("blankgrass:meadow:1"),
    noise = new NoiseGenerator("blankgrass:patches");
  const samples: GrassSample[] = [];
  for (let i = 0; i < GRASS_STUDY.capacity; i++) {
    const x = GRASS_STUDY.x + (random() - 0.5) * GRASS_STUDY.size;
    const z = GRASS_STUDY.z + (random() - 0.5) * GRASS_STUDY.size;
    const scale = 0.6 + random() * 0.65,
      yaw = random() * Math.PI * 2,
      tint = random();
    const patch = noise.sample(x * 0.13, z * 0.13);
    // Irregular clumps and a sparse winding footpath, without changing terrain/collision.
    const path = Math.abs(x - (GRASS_STUDY.x + Math.sin(z * 0.12) * 3));
    if (
      path < 1.1 ||
      patch < -0.55 ||
      random() < Math.max(0, 0.2 - patch * 0.25)
    )
      continue;
    samples.push({
      x,
      z,
      scale,
      yaw,
      tint,
      flower: tint > 0.975 && patch > 0.05,
    });
  }
  return samples;
}
export function meadowColor(x: number, z: number): [number, number, number] {
  const patch = Math.sin(x * 0.32 + Math.sin(z * 0.22)) * Math.cos(z * 0.25);
  const path = Math.abs(x - (GRASS_STUDY.x + Math.sin(z * 0.12) * 3));
  const soil = Math.max(0, 1 - path / 1.6);
  const edge = Math.min(
    1,
    Math.max(
      0,
      (GRASS_STUDY.size / 2 -
        Math.max(Math.abs(x - GRASS_STUDY.x), Math.abs(z - GRASS_STUDY.z))) /
        3,
    ),
  );
  const green = [
    0.105 + patch * 0.018 + soil * 0.12,
    0.205 + patch * 0.035 - soil * 0.045,
    0.028 + soil * 0.055,
  ];
  return green.map((v, i) => [0.18, 0.22, 0.18][i] * (1 - edge) + v * edge) as [
    number,
    number,
    number,
  ];
}
