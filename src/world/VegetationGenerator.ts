import { generateVegetationV2 } from "./VegetationV2";
import { treeHabitat } from "./TreeHabitat";
import { seededRandom } from "../utils/SeededRandom";
import type { WorldGenerator } from "./WorldGenerator";
import type { Detail, DetailKind } from "./types";

export function generateVegetation(
  terrain: WorldGenerator,
  cx: number,
  cz: number,
): Detail[] {
  if (terrain.version === 2 && "waterLevel" in terrain)
    return generateVegetationV2(
      terrain as WorldGenerator & { waterLevel(x: number, z: number): number },
      cx,
      cz,
    );
  const c = terrain.config,
    random = seededRandom(`${c.seed}:detail:${cx}:${cz}`),
    details: Detail[] = [];
  const candidates = Math.floor(
    ((c.chunkSize * c.chunkSize) / 65) * c.vegetationDensity,
  );
  for (let i = 0; i < candidates; i++) {
    const x = (cx + random()) * c.chunkSize,
      z = (cz + random()) * c.chunkSize;
    const s = terrain.surface(x, z),
      biome = terrain.biomes.sample(x, z, s.height, s.slope);
    const chance = random();
    if (s.height < c.seaLevel + 3 || s.slope > 1.15 || biome.snow > 0.45)
      continue;
    let kind: DetailKind = "grass";
    if (chance < 0.035) kind = "rock";
    else if (chance < 0.09) kind = "bush";
    else if (
      chance < 0.12 + biome.forest * 0.55 &&
      treeHabitat(1, c, biome, s.height, s.slope, c.seaLevel, 0)
    )
      kind = "tree";
    else if (
      biome.name === "Desert" ||
      biome.name === "Beaches" ||
      s.slope > 0.5
    )
      continue;
    details.push({
      kind,
      x: x - cx * c.chunkSize,
      y: s.height - 0.15,
      z: z - cz * c.chunkSize,
      scale: 0.7 + random() * 0.9,
      rotation: random() * Math.PI * 2,
      tint: random(),
      spawnIndex: i,
    });
  }
  const foodRandom = seededRandom(`${c.seed}:food:${cx}:${cz}`);
  for (let i = 0; i < Math.floor((c.chunkSize * c.chunkSize) / 330); i++) {
    const x = (cx + foodRandom()) * c.chunkSize,
      z = (cz + foodRandom()) * c.chunkSize,
      s = terrain.surface(x, z),
      b = terrain.biomes.sample(x, z, s.height, s.slope);
    const chance = foodRandom();
    if (
      s.height < c.seaLevel + 1 ||
      s.slope > 0.65 ||
      ["Ocean", "Snowy mountains", "Desert"].includes(b.name)
    )
      continue;
    const kind: DetailKind =
      b.name === "Forest" && chance < 0.65
        ? "mushrooms"
        : chance < 0.8
          ? "berries"
          : "edible-plant";
    details.push({
      kind,
      x: x - cx * c.chunkSize,
      y: s.height,
      z: z - cz * c.chunkSize,
      scale: 0.8 + foodRandom() * 0.4,
      rotation: foodRandom() * Math.PI * 2,
      tint: foodRandom(),
      spawnIndex: i,
    });
  }
  return details;
}
