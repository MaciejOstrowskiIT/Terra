import { isBlankSeed } from "../world/SandboxSeed";
import { seededRandom } from "../utils/SeededRandom";
import { animalRegistry, type Species } from "./AnimalRegistry";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import type { Vec3 } from "../building/BuildingRegistry";
export interface AnimalSpawn {
  id: string;
  species: Species;
  position: Vec3;
}
/** Independent stream: wildlife never shifts existing terrain, vegetation or food IDs. */
export function animalSpawns(
  terrain: TerrainGenerator,
  cx: number,
  cz: number,
  density: number,
): AnimalSpawn[] {
  if (isBlankSeed(terrain.config.seed)) return [];
  const out: AnimalSpawn[] = [],
    c = terrain.config,
    size = c.chunkSize;
  for (const d of animalRegistry.all()) {
    const random = seededRandom(
        `${c.seed}:${terrain.version === 2 ? "g2:" : ""}wildlife:${cx}:${cz}:${d.id}`,
      ),
      count = (d.density * density * size * size) / (128 * 128);
    for (let i = 0; i < Math.ceil(count); i++) {
      const chance = random(),
        x = (cx + random()) * size,
        z = (cz + random()) * size;
      if (chance > Math.min(1, count - i)) continue;
      const s = terrain.surface(x, z),
        b = terrain.biomes.sample(x, z, s.height, s.slope);
      const expanded: Record<Species, string[]> = {
        deer: ["Forest", "Pine Forest", "Autumn Forest", "Grasslands"],
        boar: ["Forest", "Autumn Forest", "Swamp"],
        wolf: [
          "Forest",
          "Pine Forest",
          "Autumn Forest",
          "Mountains",
          "Snowy mountains",
          "Tundra",
        ],
        rabbit: ["Grasslands", "Autumn Forest", "Tundra"],
      };
      const allowed =
        terrain.version === 2
          ? expanded[d.id].includes(b.name)
          : d.biomes.includes(b.name);
      if (
        s.height < terrain.waterLevel(x, z) + 1.5 ||
        s.slope > d.maxSlope ||
        !allowed ||
        (terrain.version === 2 &&
          d.id === "wolf" &&
          (b.temperature ?? 0.5) > 0.78)
      )
        continue;
      if (out.some((p) => Math.hypot(p.position[0] - x, p.position[2] - z) < 3))
        continue;
      out.push({
        id: `a${terrain.version}:${encodeURIComponent(c.seed)}:${size}:${cx},${cz}:${d.id}:${i}`,
        species: d.id,
        position: [x, s.height + 0.06, z],
      });
    }
  }
  return out;
}
