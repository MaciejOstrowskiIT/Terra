export interface WorldConfig {
  waterVersion?: 2 | 3 | 4 | 5;
  riverSettings?: import("../water/WaterDefinitions").RiverSettings;
  caveVersion?: 0 | 1;
  caveBlockedRegions?: string[];
  caveEntranceVersion?: 1 | 2;
  caveEntranceSettings?: {
    caveEntranceType?: "auto" | "hillside" | "rocky_mound";
    terrainBlendRadius?: number;
    entranceIrregularity?: number;
  };
  caveLegacyEntranceRegions?: string[];
  seed: string;
  generatorVersion?: 1 | 2;
  biomeView?: boolean;
  lodView?: boolean;
  riverView?: boolean;
  chunkSize: number;
  resolution: number;
  renderDistance: number;
  detailDistance?: number;
  /** Local simulation reach in metres. Does not govern server authority. */
  simulationDistance?: number;
  /** Visual vegetation/detail reach multiplier; never changes generation. */
  objectDetail?: number;
  adaptiveQuality?: boolean;
  targetFPS?: number;
  renderScale?: number;
  heightScale: number;
  seaLevel: number;
  frequency: number;
  amplitude: number;
  lacunarity: number;
  persistence: number;
  /** Local visual grass preferences; never included in generation metadata. */
  grassEnabled?: boolean;
  grassDensity?: number;
  grassDistance?: number;
  grassWind?: boolean;
  vegetationDensity: number;
  wireframe: boolean;
  fog: boolean;
}
export const defaultConfig: WorldConfig = {
  seed: "alpine-2408",
  generatorVersion: 2,
  biomeView: false,
  lodView: false,
  riverView: false,
  chunkSize: 128,
  resolution: 64,
  renderDistance: 16,
  detailDistance: 3,
  simulationDistance: 160,
  objectDetail: 1,
  adaptiveQuality: true,
  targetFPS: 60,
  renderScale: 1,
  heightScale: 210,
  seaLevel: 0,
  frequency: 0.0013,
  amplitude: 1,
  lacunarity: 2.04,
  persistence: 0.48,
  grassEnabled: true,
  grassDensity: 1,
  grassDistance: 56,
  grassWind: true,
  vegetationDensity: 1,
  wireframe: false,
  fog: true,
};
export type BiomeName =
  | "Grasslands"
  | "Forest"
  | "Desert"
  | "Mountains"
  | "Snowy mountains"
  | "Beaches"
  | "Ocean"
  | "Pine Forest"
  | "Autumn Forest"
  | "Tundra"
  | "Swamp";
export type DetailKind =
  "tree" | "rock" | "grass" | "bush" | "berries" | "mushrooms" | "edible-plant";
export type TreeSpecies =
  "pine" | "oak" | "birch" | "autumn" | "dead" | "snow-pine";
export interface Detail {
  species?: TreeSpecies;
  variant?: number;
  decoration?: "log" | "flower" | "reed" | "shrub";
  kind: DetailKind;
  x: number;
  y: number;
  z: number;
  scale: number;
  rotation: number;
  tint: number;
  spawnIndex?: number;
}
export interface ChunkData {
  /** Ephemeral, worker-generated distant presentation; never persisted. */
  forest?: import("./DistantVegetationData").ForestData;
  riverSprings?: import("./RiverSprings").RiverSpring[];
  /** Original heightmap grid, before local entrance clipping adds rim vertices. */
  gridResolution?: number;
  entranceRevision?: string;
  biomeColors?: Float32Array;
  /** Cached visual habitat samples on the original terrain grid. */
  grassCoverage?: Float32Array;
  waterPositions?: Float32Array;
  waterAttributes?: Float32Array;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  details: Detail[];
}
export interface ChunkRequest {
  /** Client worker cache only; never changes generation or save data. */
  cache?: boolean;
  id: number;
  epoch: number;
  x: number;
  z: number;
  detailLevel?: "near" | "far";
  segments?: number;
  config: WorldConfig;
}
export interface ChunkResponse extends Omit<ChunkRequest, "config"> {
  data?: ChunkData;
  error?: string;
  generationMs?: number;
  waterGenerationMs?: number;
  forestGenerationMs?: number;
  cacheHit?: boolean;
  cacheReadMs?: number;
}
