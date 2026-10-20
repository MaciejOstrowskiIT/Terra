import { LegacyTerrainGenerator } from "./LegacyTerrainGenerator";
import {
  generationMetadata,
  type WorldGenerationMetadata,
} from "./GenerationMetadata";
import { defaultConfig } from "./types";
import { buildingRegistry } from "../building/BuildingRegistry";
/** Older saves did not store terrain knobs. Infer the grid from stable IDs, then
 * refuse a demonstrably incompatible default terrain before writing a migration. */
export function inferLegacyGeneration(raw: unknown): WorldGenerationMetadata {
  const value = raw as {
      mutations?: { id?: unknown }[];
      buildings?: {
        pieces?: {
          type: string;
          grounded?: boolean;
          position?: number[];
          yaw?: number;
        }[];
      };
    },
    metadata = generationMetadata({ ...defaultConfig, waterVersion: 2 }, 1),
    sizes = new Set<number>();
  if (Array.isArray(value.mutations))
    for (const mutation of value.mutations)
      if (typeof mutation?.id === "string") {
        const size = Number(mutation.id.split(":")[2]);
        if ([64, 128, 256].includes(size)) sizes.add(size);
      }
  if (sizes.size > 1)
    throw new Error(
      "This legacy save contains multiple terrain grids. Refusing to change the world beneath saved buildings.",
    );
  if (sizes.size === 1) metadata.parameters.chunkSize = [...sizes][0];
  const terrain = new LegacyTerrainGenerator({
    ...defaultConfig,
    ...metadata.parameters,
    generatorVersion: 1,
  });
  for (const piece of value.buildings?.pieces ?? []) {
    const definition = buildingRegistry.get(piece?.type);
    if (
      !definition?.foundation ||
      !piece.grounded ||
      !Array.isArray(piece.position) ||
      piece.position.length !== 3 ||
      !piece.position.every(Number.isFinite) ||
      !Number.isFinite(piece.yaw)
    )
      continue;
    const [x, y, z] = piece.position,
      c = Math.cos(piece.yaw!),
      s = Math.sin(piece.yaw!);
    let ground = terrain.height(x, z);
    for (const [dx, dz] of definition.footprint) {
      const lx = dx * 0.98,
        lz = dz * 0.98;
      ground = Math.max(
        ground,
        terrain.height(x + lx * c + lz * s, z - lx * s + lz * c),
      );
    }
    if (y - ground < -1 || y - ground > 2)
      throw new Error(
        "This legacy world has custom terrain settings that were not stored by the old save format. Its saved foundations do not match the legacy defaults. Restore the original terrain settings before loading; the save and buildings were left untouched.",
      );
  }
  return metadata;
}
