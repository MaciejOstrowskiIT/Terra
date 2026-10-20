import type { CaveEntrance } from "./CaveTypes";
import type { Detail } from "../world/types";
import { seededRandom } from "../utils/SeededRandom";
import {
  entranceDistance,
  entranceElevation,
  entranceLocal,
  entranceSurfaceHeight,
  entranceWorld,
} from "./CaveEntrance";

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export function entranceSlope(e: CaveEntrance, x: number, z: number): number {
  return (
    Math.hypot(
      entranceElevation(e, x + 0.4, z) - entranceElevation(e, x - 0.4, z),
      entranceElevation(e, x, z + 0.4) - entranceElevation(e, x, z - 0.4),
    ) / 0.8
  );
}
/** Grassy shelves above, exposed angular stone on steep faces and the mouth rim. */
export function entranceRockWeight(
  e: CaveEntrance,
  x: number,
  z: number,
): number {
  if (!e.profile) return 0;
  const [u, v] = entranceLocal(e, x, z),
    rise = entranceElevation(e, x, z),
    slope = entranceSlope(e, x, z),
    footprint = smooth(0.06, 0.8, rise);
  const rim =
    (1 - smooth(1, 5, Math.abs(u - 4))) *
    (1 - smooth(2, 6, Math.abs(Math.abs(v) - e.width * 0.5)));
  return Math.min(
    0.98,
    Math.max(footprint * smooth(0.24, 0.85, slope), rim * 0.9),
  );
}
export function entranceBlocksDetail(
  e: CaveEntrance,
  x: number,
  z: number,
  kind: Detail["kind"],
  surface: number,
): boolean {
  const [u, v] = entranceLocal(e, x, z);
  if (kind === "tree" && u > -20 && u < 5 && Math.abs(v) < e.width * 0.5 + 4)
    return true;
  if (
    entranceDistance(e, x, surface, z) < -0.08 ||
    (u > -8 && u < 3 && Math.abs(v) < e.width * 0.5 + 0.6)
  )
    return true;
  const rise = entranceElevation(e, x, z);
  if (rise > 0.08 && (kind === "tree" || kind === "rock")) return true;
  return (
    rise > 0.08 &&
    (entranceRockWeight(e, x, z) > 0.6 || entranceSlope(e, x, z) > 0.72)
  );
}
/** Extra unharvestable tufts use the existing grass batch, never a per-tuft mesh. */
export function entranceGrass(
  entrances: readonly CaveEntrance[],
  cx: number,
  cz: number,
  size: number,
  height: (x: number, z: number) => number,
  density: number,
): Detail[] {
  const out: Detail[] = [];
  if (density <= 0) return out;
  for (const e of entrances) {
    if (!e.profile || (e.profile.vegetation ?? 0) <= 0) continue;
    const random = seededRandom(e.id + ":grass:1"),
      r = e.profile.terrainBlendRadius;
    for (let i = 0; i < 128; i++) {
      const u = i < 32 ? 9 + random() * 9 : -r + random() * (e.length + r * 2),
        v = (random() * 2 - 1) * (i < 32 ? 5 : r),
        scale = 0.5 + random() * 0.65,
        rotation = random() * Math.PI * 2,
        tint = random(),
        [x, z] = entranceWorld(e, u, v);
      if (
        Math.floor(x / size) !== cx ||
        Math.floor(z / size) !== cz ||
        tint > Math.min(1, density) * (e.profile.vegetation ?? 0) ||
        (entranceElevation(e, x, z) < 0.03 && Math.abs(v) > e.width * 0.5 + 6)
      )
        continue;
      const y = entranceSurfaceHeight(entrances, x, z, height(x, z));
      if (entranceBlocksDetail(e, x, z, "grass", y)) continue;
      out.push({
        kind: "grass",
        x: x - cx * size,
        y: y - 0.04,
        z: z - cz * size,
        scale,
        rotation,
        tint,
        variant: 1,
        decoration: i % 9 === 0 ? "flower" : undefined,
      });
    }
  }
  return out;
}
