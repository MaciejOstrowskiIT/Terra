import { seededRandom } from "../utils/SeededRandom";
import type { CaveField } from "./CaveField";
import type { MinePart, DungeonCrate } from "./CaveTypes";
export function generateDungeon(field: CaveField): {
  mine: MinePart[];
  crates: DungeonCrate[];
} {
  const mine: MinePart[] = [],
    crates: DungeonCrate[] = [],
    random = seededRandom(field.network.id + ":mine");
  for (const edge of field.network.edges.filter(
    (e) => (e.a === 2 && e.b === 3) || (e.a === 3 && e.b === 7),
  )) {
    for (let k = 1; k < edge.points.length; k++) {
      const a = edge.points[k - 1],
        b = edge.points[k],
        yaw = Math.atan2(b[0] - a[0], b[2] - a[2]),
        length = Math.hypot(b[0] - a[0], b[2] - a[2]);
      for (let j = 0; j < Math.ceil(length / 3); j++) {
        const t = j / Math.ceil(length / 3),
          x = a[0] + (b[0] - a[0]) * t,
          z = a[2] + (b[2] - a[2]) * t,
          y = field.ground(x, z, a[1] + (b[1] - a[1]) * t);
        mine.push({
          position: [x, y + 0.045, z],
          scale: [1.7, 0.09, 0.2],
          yaw,
          kind: "sleeper",
        });
        for (const side of [-1, 1])
          mine.push({
            position: [
              x + Math.cos(yaw) * side * 0.65,
              y + 0.12,
              z - Math.sin(yaw) * side * 0.65,
            ],
            scale: [0.08, 0.08, 3],
            yaw,
            kind: "rail",
          });
        if (j === 0) {
          for (const side of [-1, 1]) {
            const px = x + Math.cos(yaw) * side * 2.2,
              pz = z - Math.sin(yaw) * side * 2.2,
              py = field.ground(px, pz, a[1] + (b[1] - a[1]) * t);
            mine.push({
              position: [px, py + 2, pz],
              scale: [0.3, 4, 0.3],
              yaw,
              kind: "beam",
            });
          }
          mine.push({
            position: [x, y + 4, z],
            scale: [4.8, 0.3, 0.3],
            yaw,
            kind: "beam",
          });
          if (k % 2 === 0)
            mine.push({
              position: [
                x + Math.cos(yaw) * 1.9,
                y + 2.5,
                z - Math.sin(yaw) * 1.9,
              ],
              scale: [0.18, 0.3, 0.18],
              yaw,
              kind: "lantern",
            });
        }
      }
    }
  }
  for (const index of [2, 3, 7]) {
    const n = field.network.nodes[index],
      x = n.position[0] + 2,
      z = n.position[2] + 2,
      y = field.ground(x, z, n.position[1]);
    crates.push({
      id: `${field.network.id}:crate:${index}`,
      position: [x, y + 0.04, z],
      loot: {
        wood: 5 + Math.floor(random() * 9),
        "fiber-rope": 1 + Math.floor(random() * 3),
        "copper-ore": 3 + Math.floor(random() * 5),
        torch: 1,
      },
    });
  }
  return { mine, crates };
}
