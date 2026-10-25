import type { BiomeName, ChunkData, WorldConfig } from "./types";
export interface BiomeSample {
  name: BiomeName;
  color: [number, number, number];
  forest: number;
  snow: number;
  /** Continuous visual ground cover, separate from categorical biome names. */
  grass?: number;
  temperature?: number;
  moisture?: number;
  wetland?: number;
}
export interface Surface {
  height: number;
  slope: number;
  normal: [number, number, number];
}
export interface RegionInfo {
  id: string;
  name: string;
  terrain: string;
  temperature: number;
  moisture: number;
  elevation: number;
  biomes: BiomeName[];
  rivers: number;
  lakes: number;
}
export interface WorldGenerator {
  readonly version: 1 | 2;
  readonly config: WorldConfig;
  readonly biomes: {
    sample(x: number, z: number, height: number, slope: number): BiomeSample;
  };
  height(x: number, z: number): number;
  surface(x: number, z: number): Surface;
  generateChunk(cx: number, cz: number, details?: boolean): ChunkData;
}
