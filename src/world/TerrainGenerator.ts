import { isBlankSeed } from "./SandboxSeed";
import { BlankTerrainGenerator } from "./BlankTerrainGenerator";
import { LegacyTerrainGenerator } from "./LegacyTerrainGenerator";
import { ContinentalGenerator } from "./ContinentalGenerator";
import type { WorldGenerator, Surface, RegionInfo } from "./WorldGenerator";
import type { ChunkData, WorldConfig } from "./types";
/** Versioned facade shared by gameplay and workers. Legacy height, biome and RNG algorithms stay isolated. */
export class TerrainGenerator implements WorldGenerator {
  readonly version: 1 | 2;
  readonly implementation: LegacyTerrainGenerator | ContinentalGenerator;
  private legacyLODs = new Map<number, LegacyTerrainGenerator>();
  readonly config: WorldConfig;
  constructor(config: WorldConfig) {
    this.config = {
      ...config,
      ...(isBlankSeed(config.seed)
        ? { vegetationDensity: 0, caveVersion: 0 as const }
        : {}),
    };
    this.version = config.generatorVersion ?? 1;
    this.implementation = isBlankSeed(config.seed)
      ? new BlankTerrainGenerator(this.config)
      : this.version === 2
        ? new ContinentalGenerator(this.config)
        : new LegacyTerrainGenerator(this.config);
  }
  get biomes(): WorldGenerator["biomes"] {
    return this.implementation.biomes;
  }
  height(x: number, z: number): number {
    return this.implementation.height(x, z);
  }
  surface(x: number, z: number): Surface {
    return this.implementation.surface(x, z);
  }
  waterLevel(x: number, z: number): number {
    return this.implementation instanceof ContinentalGenerator
      ? this.implementation.waterLevel(x, z)
      : this.config.seaLevel;
  }
  waterProximity(x: number, z: number): { level: number; distance: number } {
    if (this.implementation instanceof ContinentalGenerator) {
      const s = this.implementation.waterPoint(x, z);
      if (s.height < this.config.seaLevel + 1.5)
        return { level: this.config.seaLevel, distance: 0 };
      return {
        level: Math.max(this.config.seaLevel, s.level),
        distance: Math.max(0, s.shore),
      };
    }
    return {
      level: this.config.seaLevel,
      distance: Math.max(0, this.height(x, z) - this.config.seaLevel),
    };
  }
  region(x: number, z: number, includeWater = true): RegionInfo | null {
    return this.implementation instanceof ContinentalGenerator
      ? this.implementation.regions.get(x, z, includeWater)
      : null;
  }
  generateChunk(
    x: number,
    z: number,
    details = true,
    segments = this.config.resolution,
    visualOnly = false,
  ): ChunkData {
    if (this.implementation instanceof ContinentalGenerator)
      return this.implementation.generateChunk(
        x,
        z,
        details,
        segments,
        visualOnly,
      );
    let generator = this.implementation;
    if (segments !== this.config.resolution) {
      let lod = this.legacyLODs.get(segments);
      if (!lod) {
        lod = new (
          isBlankSeed(this.config.seed)
            ? BlankTerrainGenerator
            : LegacyTerrainGenerator
        )({
          ...this.config,
          resolution: segments,
        });
        this.legacyLODs.set(segments, lod);
      }
      generator = lod;
    }
    return generator.generateChunk(x, z, details);
  }
}
