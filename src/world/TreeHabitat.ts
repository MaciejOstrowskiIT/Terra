import type { BiomeSample } from "./WorldGenerator";
import type { TreeSpecies, WorldConfig } from "./types";

/** Shared habitat rules. Presentation sampling must never alter near-tree RNG or IDs. */
export function treeHabitat(
  version: 1 | 2,
  config: WorldConfig,
  biome: BiomeSample,
  height: number,
  slope: number,
  water: number,
  variant: number,
): boolean {
  if (version === 1)
    return (
      height >= config.seaLevel + 3 &&
      slope < 0.55 &&
      biome.snow <= 0.45 &&
      biome.name !== "Desert" &&
      height < config.heightScale * 0.65
    );
  return (
    height >= water + 0.22 &&
    slope < 0.48 &&
    (!["Desert", "Tundra", "Mountains", "Snowy mountains"].includes(
      biome.name,
    ) ||
      variant < 0.16)
  );
}

export function treeSpecies(biome: BiomeSample, variant: number): TreeSpecies {
  return biome.name === "Snowy mountains"
    ? "snow-pine"
    : ["Desert", "Tundra", "Mountains"].includes(biome.name)
      ? "dead"
      : biome.name === "Pine Forest"
        ? "pine"
        : biome.name === "Autumn Forest"
          ? "autumn"
          : variant < 0.22
            ? "birch"
            : variant < 0.82
              ? "oak"
              : "pine";
}
