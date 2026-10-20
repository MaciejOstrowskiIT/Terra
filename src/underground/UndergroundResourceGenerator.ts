import { seededRandom } from "../utils/SeededRandom";
import type { CaveOre, CaveDecoration, OreKind } from "./CaveTypes";
import type { CaveField } from "./CaveField";
import { entranceWorld } from "./CaveEntrance";
export const oreDefinitions: Record<
  OreKind,
  { name: string; health: number; yield: number; tier: number; color: string }
> = {
  "copper-ore": {
    name: "Copper deposit",
    health: 180,
    yield: 12,
    tier: 1,
    color: "#ad7449",
  },
  "tin-ore": {
    name: "Tin deposit",
    health: 150,
    yield: 10,
    tier: 1,
    color: "#a7b5b1",
  },
  "iron-ore": {
    name: "Iron deposit",
    health: 260,
    yield: 14,
    tier: 2,
    color: "#675c56",
  },
  crystal: {
    name: "Crystal cluster",
    health: 220,
    yield: 6,
    tier: 2,
    color: "#75dbe9",
  },
};
export function generateUndergroundResources(field: CaveField): {
  ores: CaveOre[];
  decorations: CaveDecoration[];
} {
  const network = field.network,
    random = seededRandom(network.id + ":resources"),
    ores: CaveOre[] = [],
    decorations: CaveDecoration[] = [];
  for (const node of network.nodes) {
    if (node.radius < 5) continue;
    for (let i = 0; i < 5; i++) {
      const angle = random() * Math.PI * 2,
        r = node.radius * (0.4 + random() * 0.32),
        x = node.position[0] + Math.cos(angle) * r,
        z = node.position[2] + Math.sin(angle) * r,
        y = field.ground(x, z, node.position[1]);
      if (field.density(x, y + 0.8, z) >= 0) continue;
      const kind: OreKind =
        node.biome === "Deep Mineral Caves"
          ? random() < 0.35
            ? "crystal"
            : "iron-ore"
          : node.biome === "Frozen Caves"
            ? random() < 0.35
              ? "crystal"
              : "tin-ore"
            : random() < 0.6
              ? "copper-ore"
              : "tin-ore";
      // Existing mutation addressing stays version-scoped; cave namespace avoids surface candidate IDs.
      const seed = network.id.split(":")[1],
        version = network.id.includes(":g2:") ? 2 : 1;
      ores.push({
        id: `r${version}:${seed}:cave:${network.region}:rock:${node.id.split(":").at(-1)}-${i}`,
        kind,
        position: [x, y + 0.25, z],
        scale: 0.65 + random() * 0.35,
      });
    }
    for (let i = 0; i < 9; i++) {
      const angle = random() * Math.PI * 2,
        r = node.radius * (0.35 + random() * 0.45),
        x = node.position[0] + Math.cos(angle) * r,
        z = node.position[2] + Math.sin(angle) * r,
        floor = field.ground(x, z, node.position[1]),
        ceiling = field.ceiling(x, z, node.position[1]),
        height = 0.5 + random() * 1.8,
        kind =
          i % 4 === 0
            ? "stalactite"
            : i % 5 === 0
              ? "mushroom"
              : node.biome === "Deep Mineral Caves" && i % 3 === 0
                ? "crystal"
                : i % 7 === 0
                  ? "rubble"
                  : "stalagmite";
      decorations.push({
        position: [x, kind === "stalactite" ? ceiling - height : floor, z],
        scale: [0.25 + random() * 0.45, height, 0.25 + random() * 0.45],
        kind,
        yaw: random() * Math.PI * 2,
      });
    }
    if (node.radius > 11) {
      const x = node.position[0] + node.radius * 0.6,
        z = node.position[2],
        floor = field.ground(x, z, node.position[1]),
        ceiling = field.ceiling(x, z, node.position[1]);
      decorations.push({
        position: [x, floor, z],
        scale: [0.7, ceiling - floor, 0.7],
        kind: "pillar",
        yaw: 0,
      });
    }
  }
  const end = network.nodes[7],
    parent = network.nodes[3],
    dx = end.position[0] - parent.position[0],
    dz = end.position[2] - parent.position[2],
    length = Math.hypot(dx, dz);
  for (let i = 0; i < 4; i++) {
    const side = (i - 1.5) * 0.9,
      x = end.position[0] + (dx / length) * 3 - (dz / length) * side,
      z = end.position[2] + (dz / length) * 3 + (dx / length) * side,
      y = field.ground(x, z, end.position[1]);
    decorations.push({
      position: [x, y + 0.7, z],
      scale: [1.1, 1.3, 1.1],
      kind: "rubble",
      yaw: i,
    });
  }
  for (const e of network.entrances) {
    // The opening and mound are real terrain. Only a few small stones remain beside the path.
    if (e.profile) {
      const random = seededRandom(e.id + ":outcrops:1");
      for (let i = 0; i < 6; i++) {
        const [x, z] = entranceWorld(
            e,
            -1 + i * 2.6,
            (i % 2 ? 1 : -1) * (e.width / 2 + 2.3 + random() * 1.4),
          ),
          large = i < 4;
        decorations.push({
          position: [x, field.height(x, z) - (large ? 0.6 : 0.15), z],
          scale: large
            ? [2.1 + random() * 0.8, 1.8 + random() * 1.1, 2 + random() * 0.6]
            : [
                0.6 + random() * 0.5,
                0.4 + random() * 0.3,
                0.5 + random() * 0.4,
              ],
          kind: "rubble",
          yaw: random() * 6.28,
          exposed: true,
        });
      }
      continue;
    }
    for (let i = 0; i <= 4; i++)
      for (const side of [-1, 1]) {
        const x = e.position[0] + i * 8,
          z = e.position[2] + side * (e.width / 2 + 0.5);
        decorations.push({
          position: [x, field.height(x, z) - 0.3, z],
          scale: [1.7, 1.1 + random() * 0.6, 1.25],
          kind: "rubble",
          yaw: random() * 6.28,
          exposed: true,
        });
      }
  }
  return { ores, decorations };
}
