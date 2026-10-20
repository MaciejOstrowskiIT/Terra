export type ResourceKind = "tree" | "rock" | "bush";
export type MaterialKind =
  | "wood"
  | "stone"
  | "fiber"
  | "copper-ore"
  | "tin-ore"
  | "iron-ore"
  | "crystal";

/** Candidate index, not the filtered array offset, survives biome/density filtering. */
export function resourceId(
  seed: string | number,
  kind: ResourceKind,
  chunkX: number,
  chunkZ: number,
  spawnIndex: number,
  chunkSize = 128,
  version: 1 | 2 = 1,
): string {
  return `r${version}:${encodeURIComponent(String(seed))}:${chunkSize}:${chunkX},${chunkZ}:${kind}:${spawnIndex}`;
}
export const isHarvestable = (kind: string): kind is ResourceKind =>
  kind === "tree" || kind === "rock" || kind === "bush";
