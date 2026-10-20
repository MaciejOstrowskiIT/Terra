import { TerrainGenerator } from "../world/TerrainGenerator";
import type { WorldConfig } from "../world/types";
import type { CaveData } from "./CaveTypes";
import { generateCaveNetwork } from "./CaveNetworkGenerator";
import { CaveField } from "./CaveField";
import { generateCaveMesh } from "./CaveMeshGenerator";
import { generateUndergroundResources } from "./UndergroundResourceGenerator";
import { generateDungeon } from "./DungeonGenerator";
export function generateCaveData(
  config: WorldConfig,
  x: number,
  z: number,
): CaveData | undefined {
  const started = performance.now(),
    terrain = new TerrainGenerator(config),
    network = generateCaveNetwork(terrain, x, z);
  if (!network) return;
  const field = new CaveField(network, terrain),
    mesh = generateCaveMesh(field),
    resources = generateUndergroundResources(field),
    dungeon = generateDungeon(field),
    water: number[] = [];
  // Clip a level slice to the air/rock boundary; pools are at most 0.5 m deep.
  for (const n of network.nodes
    .filter(
      (n, index) =>
        n.radius >= 6 &&
        n.biome === "Limestone Caves" &&
        network.edges.filter((e) => e.a === index || e.b === index).length ===
          1,
    )
    .slice(0, 2)) {
    const level = n.position[1] - 2.5 + 0.15,
      r = Math.ceil(n.radius);
    for (let z = -r; z < r; z++)
      for (let x = -r; x < r; x++)
        for (const offsets of [
          [
            [0, 0],
            [0, 1],
            [1, 0],
          ],
          [
            [1, 0],
            [0, 1],
            [1, 1],
          ],
        ]) {
          let polygon = offsets.map(([dx, dz]) => ({
            x: n.position[0] + x + dx,
            z: n.position[2] + z + dz,
            d: 0,
          }));
          for (const p of polygon) p.d = field.density(p.x, level, p.z);
          const clipped: typeof polygon = [];
          for (let i = 0; i < 3; i++) {
            const a = polygon[i],
              b = polygon[(i + 1) % 3];
            if (a.d < 0) clipped.push(a);
            if (a.d < 0 !== b.d < 0) {
              const t = a.d / (a.d - b.d);
              clipped.push({
                x: a.x + (b.x - a.x) * t,
                z: a.z + (b.z - a.z) * t,
                d: 0,
              });
            }
          }
          for (let i = 1; i < clipped.length - 1; i++)
            for (const p of [clipped[0], clipped[i], clipped[i + 1]])
              water.push(
                p.x - network.origin[0],
                level - network.origin[1],
                p.z - network.origin[2],
              );
        }
  }
  return {
    ...mesh,
    network,
    ...resources,
    ...dungeon,
    water: new Float32Array(water),
    generationMs: performance.now() - started,
  };
}
