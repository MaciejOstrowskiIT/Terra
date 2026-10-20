import type { TerrainGenerator } from "../world/TerrainGenerator";
import type { Vec3 } from "../building/BuildingRegistry";
import { seededRandom } from "../utils/SeededRandom";
import {
  CAVE_REGION_SIZE,
  caveKey,
  type CaveNetwork,
  type CaveNode,
  type CaveEntrance,
  type CaveEdge,
} from "./CaveTypes";
import { caveBiome } from "./CaveBiomeManager";
import { terrainAwareEntrances } from "./CaveEntrance";
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** One bounded connected graph per macroregion; whole networks, never unrelated chunk tunnels. */
export function generateCaveNetwork(
  terrain: TerrainGenerator,
  rx: number,
  rz: number,
): CaveNetwork | null {
  if (
    terrain.config.caveVersion !== 1 ||
    terrain.config.caveBlockedRegions?.includes(`${rx},${rz}`)
  )
    return null;
  const id = caveKey(terrain.config.seed, terrain.version, rx, rz),
    random = seededRandom(id),
    ox = rx * CAVE_REGION_SIZE,
    oz = rz * CAVE_REGION_SIZE;
  let entrance: CaveEntrance | undefined;
  for (let attempt = 0; attempt < 18; attempt++) {
    const x = ox + 64 + Math.floor(random() * 12) * 16,
      z = oz + 96 + Math.floor(random() * 17) * 16,
      h = terrain.height(x, z);
    if (h < terrain.waterLevel(x, z) + 18) continue;
    const samples = [
      [0, -8],
      [0, 8],
      [16, 0],
      [32, 0],
      [32, -8],
      [32, 8],
    ].map(([dx, dz]) => terrain.height(x + dx, z + dz));
    if (
      samples.some((y, i) => Math.abs(y - h) > (i > 2 ? 9 : 5)) ||
      samples.some((y) => y < terrain.config.seaLevel + 12)
    )
      continue;
    // Reject ridges whose downhill side would expose the planned roof. Heightmaps stay unchanged there.
    if (
      [
        [34, 0, -2],
        [74, 8, -5],
        [124, -18, -13],
        [174, 16, -26],
        [120, 72, -33],
        [56, 77, -20],
        [170, 99, -40],
        [200, -27, -32],
        [75, -42, -12],
      ].some(([dx, dz, dy]) => terrain.height(x + dx, z + dz) < h + dy)
    )
      continue;
    const climate = terrain.biomes.sample(x, z, h, 0),
      temperature = (climate.temperature ?? (1 - climate.snow) * 0.6) * 48 - 8;
    const type =
        temperature < 3
          ? "Mountain entrance"
          : h > 100
            ? "Rocky crevice"
            : random() < 0.5
              ? "Hillside entrance"
              : "Sinkhole",
      length = type === "Rocky crevice" ? 48 : 32,
      width = type === "Sinkhole" || type === "Mountain entrance" ? 32 : 16;
    if (
      terrain.height(x + length + 2, z) < h - 2 ||
      [
        [0, -width / 2],
        [0, width / 2],
        [length, -width / 2],
        [length, width / 2],
      ].some(([dx, dz]) => {
        const y = terrain.height(x + dx, z + dz);
        return (
          Math.abs(y - h) > 10 || y < terrain.waterLevel(x + dx, z + dz) + 13
        );
      })
    )
      continue;
    entrance = {
      id: id + ":entry:0",
      position: [x, h, z],
      length,
      width,
      drop: 10,
      type,
    };
    break;
  }
  if (!entrance) return null;
  const [x, h, z] = entrance.position,
    c = terrain.biomes.sample(x, z, h, 0),
    temperature = (c.temperature ?? (1 - c.snow) * 0.6) * 48 - 8,
    geology = random(),
    nodes: CaveNode[] = [],
    edges: CaveEdge[] = [];
  const node = (
    px: number,
    py: number,
    pz: number,
    radius: number,
    scale = 0.58,
  ) => {
    const i = nodes.length;
    if (i) {
      px += (random() - 0.5) * 6;
      pz += (random() - 0.5) * 6;
      py += (random() - 0.5) * 1.2;
      radius *= 0.9 + random() * 0.2;
    }
    nodes.push({
      id: `${id}:room:${i}`,
      position: [px, py, pz],
      radius,
      verticalScale: scale,
      biome: caveBiome(temperature, h - py, geology),
    });
    return i;
  };
  // Center heights include walking clearance; gentle descents connect every level.
  node(x + entrance.length + 2, h - entrance.drop + 2.5, z, 4, 0.8);
  node(x + 74, h - 15, z + 8, 9);
  node(x + 124, h - 26, z - 18, 11);
  node(x + 174, h - 38, z + 16, 10);
  node(x + 120, h - 47, z + 72, 12);
  node(x + 56, h - 31, z + 77, 8);
  node(x + 170, h - 56, z + 99, 13, 0.8);
  node(x + 200, h - 41, z - 27, 5, 0.75);
  node(x + 75, h - 20, z - 42, 5, 0.7);
  const connect = (
    a: number,
    b: number,
    radius = 3,
    curve = 3,
    shaft = false,
  ) => {
    const pa = nodes[a].position,
      pb = nodes[b].position,
      dx = pb[0] - pa[0],
      dz = pb[2] - pa[2],
      length = Math.hypot(dx, dz) || 1,
      points: Vec3[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6,
        bend = Math.sin(t * Math.PI) * curve;
      points.push([
        mix(pa[0], pb[0], t) - (dz / length) * bend,
        mix(pa[1], pb[1], t),
        mix(pa[2], pb[2], t) + (dx / length) * bend,
      ]);
    }
    edges.push({ a, b, points, radius, shaft });
  };
  connect(0, 1, 3.2);
  connect(1, 2, 2.8, -4);
  connect(2, 3, 3.8);
  connect(3, 4, 3.3, 5);
  connect(4, 5, 2.8);
  connect(5, 1, 3.1);
  connect(4, 6, 4);
  connect(3, 7, 2.6);
  connect(1, 8, 2.6, -2);
  // A short vertical vent has a separate, walkable circuit around it.
  const vent = node(x + 122, h - 36, z + 72, 3, 0.9);
  connect(4, vent, 2.7, 0, true);
  connect(vent, 5, 3, 4);
  // A lower dead-end basin retains shallow water; through-tunnels remain dry escape routes.
  const basin = node(x + 97, h - 25, z + 42, 7, 0.65);
  connect(1, basin, 2.8, 2);
  const secondX = x + 16,
    secondZ = z + 128,
    secondH = terrain.height(secondX, secondZ);
  const entrances = [entrance];
  if (
    secondH > terrain.waterLevel(secondX, secondZ) + 18 &&
    Math.abs(secondH - h) < 10 &&
    terrain.height(secondX + entrance.length + 2, secondZ) > secondH - 2 &&
    [0, 16, entrance.length].every(
      (dx) => Math.abs(terrain.height(secondX + dx, secondZ) - secondH) < 6,
    )
  ) {
    const e: CaveEntrance = {
      ...entrance,
      id: id + ":entry:1",
      position: [secondX, secondH, secondZ],
    };
    entrances.push(e);
    const n = node(
      secondX + e.length + 2,
      secondH - e.drop + 2.5,
      secondZ,
      4,
      0.8,
    );
    connect(n, 5, 3.2, 4);
  }
  const primitives = nodes.map((n) => ({
    a: n.position,
    b: n.position,
    radius: n.radius,
    scale: n.verticalScale,
  }));
  if (geology > 0.6) {
    const n = nodes[6];
    primitives.push({
      a: [n.position[0], n.position[1], n.position[2] - 10],
      b: [n.position[0], n.position[1], n.position[2] + 10],
      radius: 8,
      scale: 1.2,
    });
  }
  for (const e of edges)
    for (let i = 1; i < e.points.length; i++)
      primitives.push({
        a: e.points[i - 1],
        b: e.points[i],
        radius: e.radius,
        scale: 0.88,
      });
  const network: CaveNetwork = {
    id,
    region: `${rx},${rz}`,
    origin: [ox, Math.floor((h - 80) / 2) * 2, oz],
    nodes,
    edges,
    entrances,
    primitives,
    temperature,
    geology,
  };
  terrainAwareEntrances(network, terrain);
  return network;
}
