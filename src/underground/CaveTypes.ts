import type { Vec3 } from "../building/BuildingRegistry";
import type { WorldConfig } from "../world/types";
export const CAVE_VERSION = 1;
export const CAVE_REGION_SIZE = 512;
export type CaveBiome =
  "Limestone Caves" | "Frozen Caves" | "Deep Mineral Caves";
export type OreKind = "copper-ore" | "tin-ore" | "iron-ore" | "crystal";
export interface EntranceProfile {
  version: 2;
  caveEntranceType: "hillside" | "rocky_mound";
  direction: [number, number];
  end: Vec3;
  floorStart: number;
  approachHeight: number;
  height: number;
  terrainBlendRadius: number;
  entranceIrregularity: number;
  phase: number;
  moundHeight: number;
  rockTint: [number, number, number];
  vegetation?: number;
}
export interface CaveEntrance {
  id: string;
  position: Vec3;
  length: number;
  width: number;
  drop: number;
  type:
    "Hillside entrance" | "Mountain entrance" | "Sinkhole" | "Rocky crevice";
  profile?: EntranceProfile;
}
export interface CaveNode {
  id: string;
  position: Vec3;
  radius: number;
  verticalScale: number;
  biome: CaveBiome;
}
export interface CaveEdge {
  a: number;
  b: number;
  points: Vec3[];
  radius: number;
  shaft?: boolean;
}
export interface CavePrimitive {
  a: Vec3;
  b: Vec3;
  radius: number;
  scale: number;
}
export interface CaveNetwork {
  id: string;
  region: string;
  origin: Vec3;
  nodes: CaveNode[];
  edges: CaveEdge[];
  entrances: CaveEntrance[];
  primitives: CavePrimitive[];
  temperature: number;
  geology: number;
}
export interface CaveOre {
  id: string;
  kind: OreKind;
  position: Vec3;
  scale: number;
}
export interface CaveDecoration {
  position: Vec3;
  scale: Vec3;
  kind:
    "stalagmite" | "stalactite" | "pillar" | "crystal" | "mushroom" | "rubble";
  yaw: number;
  exposed?: boolean;
}
export interface MinePart {
  position: Vec3;
  scale: Vec3;
  yaw: number;
  kind: "beam" | "rail" | "sleeper" | "lantern";
}
export interface DungeonCrate {
  id: string;
  position: Vec3;
  loot: Record<string, number>;
}
export interface CaveMeshData {
  entryGlow: Float32Array;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}
export interface CaveData extends CaveMeshData {
  network: CaveNetwork;
  ores: CaveOre[];
  decorations: CaveDecoration[];
  mine: MinePart[];
  crates: DungeonCrate[];
  water: Float32Array;
  generationMs: number;
}
export interface UndergroundState {
  version: 1;
  blockedRegions: string[];
  activatedRegions: string[];
  containers: Record<string, string>;
  entranceVersion?: 2;
  legacyEntranceRegions?: string[];
}
export interface CaveRequest {
  id: number;
  epoch: number;
  x: number;
  z: number;
  config: WorldConfig;
}
export interface CaveResponse {
  id: number;
  epoch: number;
  x: number;
  z: number;
  data?: CaveData;
  error?: string;
  generationMs?: number;
}
export const caveKey = (seed: string, version: 1 | 2, rx: number, rz: number) =>
  `c1:${encodeURIComponent(seed)}:g${version}:${rx},${rz}`;
