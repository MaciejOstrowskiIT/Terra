import { smoothstep } from "../utils/MathUtils";
import { NoiseGenerator } from "./NoiseGenerator";
import { BiomeGenerator } from "./BiomeGenerator";
import { generateVegetation } from "./VegetationGenerator";
import type { ChunkData, WorldConfig } from "./types";

/** Pure world-space sampling. No rendering or worker dependencies. */
export class LegacyTerrainGenerator {
  readonly version = 1 as const;
  private noise: NoiseGenerator;
  readonly biomes: BiomeGenerator;
  constructor(readonly config: WorldConfig) {
    this.noise = new NoiseGenerator(config.seed);
    this.biomes = new BiomeGenerator(config);
  }
  height(x: number, z: number): number {
    const c = this.config;
    const nx = x * c.frequency,
      nz = z * c.frequency;
    const wx = nx + this.noise.sample(nx * 0.45 + 74, nz * 0.45) * 0.65;
    const wz = nz + this.noise.sample(nx * 0.45, nz * 0.45 - 39) * 0.65;
    const continent = this.noise.fbm(
      wx * 0.38,
      wz * 0.38,
      4,
      c.lacunarity,
      c.persistence,
    );
    const erosion = this.noise.fbm(wx * 0.7 + 101, wz * 0.7 + 201, 3);
    const ridge =
      1 -
      Math.abs(
        this.noise.fbm(
          wx * 1.25 - 61,
          wz * 1.25 + 19,
          4,
          c.lacunarity,
          c.persistence,
        ),
      );
    const mountains =
      smoothstep(-0.12, 0.48, erosion) * Math.pow(ridge, 2.6) * 0.95;
    const hills =
      this.noise.fbm(wx * 2.3, wz * 2.3, 5, c.lacunarity, c.persistence) * 0.09;
    const land = smoothstep(-0.25, 0.05, continent);
    return (
      c.heightScale *
      c.amplitude *
      (continent * 0.85 + 0.05 + land * (mountains + hills))
    );
  }
  surface(
    x: number,
    z: number,
  ): { height: number; slope: number; normal: [number, number, number] } {
    // Fixed world-space derivative gives identical normals at every shared border.
    const dx = (this.height(x + 0.8, z) - this.height(x - 0.8, z)) / 1.6;
    const dz = (this.height(x, z + 0.8) - this.height(x, z - 0.8)) / 1.6;
    const inv = 1 / Math.hypot(dx, 1, dz);
    return {
      height: this.height(x, z),
      slope: Math.hypot(dx, dz),
      normal: [-dx * inv, inv, -dz * inv],
    };
  }
  generateChunk(cx: number, cz: number, includeDetails = true): ChunkData {
    const { resolution: n, chunkSize: size } = this.config;
    const count = (n + 1) ** 2;
    const positions = new Float32Array(count * 3),
      normals = new Float32Array(count * 3),
      grassCoverage = new Float32Array(count),
      colors = new Float32Array(count * 3);
    const indices = new Uint32Array(n * n * 6);
    for (let iz = 0; iz <= n; iz++)
      for (let ix = 0; ix <= n; ix++) {
        const x = cx * size + (ix * size) / n,
          z = cz * size + (iz * size) / n;
        const s = this.surface(x, z),
          i = (iz * (n + 1) + ix) * 3;
        positions.set([(ix * size) / n, s.height, (iz * size) / n], i);
        normals.set(s.normal, i);
        const b = this.biomes.sample(x, z, s.height, s.slope);
        colors.set(b.color, i);
        grassCoverage[i / 3] = b.grass ?? 0;
      }
    for (let z = 0; z < n; z++)
      for (let x = 0; x < n; x++) {
        const a = z * (n + 1) + x,
          b = a + 1,
          d = a + n + 1;
        indices.set([a, d, b, b, d, d + 1], (z * n + x) * 6);
      }
    return {
      gridResolution: n,
      grassCoverage: includeDetails ? grassCoverage : undefined,
      positions,
      normals,
      colors,
      indices,
      details: includeDetails ? generateVegetation(this, cx, cz) : [],
    };
  }
}
