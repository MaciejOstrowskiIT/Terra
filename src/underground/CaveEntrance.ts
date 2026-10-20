import type { CaveEntrance, CaveNetwork } from "./CaveTypes";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import { seededRandom } from "../utils/SeededRandom";

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
};
export function entranceLocal(
  e: CaveEntrance,
  x: number,
  z: number,
): [number, number] {
  const d = e.profile?.direction ?? [1, 0],
    dx = x - e.position[0],
    dz = z - e.position[2];
  return [dx * d[0] + dz * d[1], -dx * d[1] + dz * d[0]];
}
export function entranceWorld(
  e: CaveEntrance,
  u: number,
  v = 0,
): [number, number] {
  const d = e.profile?.direction ?? [1, 0];
  return [
    e.position[0] + d[0] * u - d[1] * v,
    e.position[2] + d[1] * u + d[0] * v,
  ];
}
export function entranceBounds(
  e: CaveEntrance,
  margin = 0,
): { x0: number; x1: number; z0: number; z1: number } {
  const r = (e.profile?.terrainBlendRadius ?? e.width / 2) + margin,
    points = [
      entranceWorld(e, -r, -r),
      entranceWorld(e, e.length + r, -r),
      entranceWorld(e, -r, r),
      entranceWorld(e, e.length + r, r),
    ];
  return {
    x0: Math.min(...points.map((p) => p[0])),
    x1: Math.max(...points.map((p) => p[0])),
    z0: Math.min(...points.map((p) => p[1])),
    z1: Math.max(...points.map((p) => p[1])),
  };
}
/** The 3D job only samples the tunnel, not the whole two-dimensional blend patch. */
export function entranceTunnelBounds(e: CaveEntrance): {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
} {
  const r = e.width / 2 + 3,
    points = [
      entranceWorld(e, -10, -r),
      entranceWorld(e, e.length + 5, -r),
      entranceWorld(e, -10, r),
      entranceWorld(e, e.length + 5, r),
    ];
  return {
    x0: Math.min(...points.map((p) => p[0])),
    x1: Math.max(...points.map((p) => p[0])),
    z0: Math.min(...points.map((p) => p[1])),
    z1: Math.max(...points.map((p) => p[1])),
  };
}
export function entranceInfluence(
  e: CaveEntrance,
  x: number,
  z: number,
  margin = 0,
): boolean {
  const [u, v] = entranceLocal(e, x, z),
    r = e.profile?.terrainBlendRadius ?? 0;
  return (
    u >= -r - margin &&
    u <= e.length + r + margin &&
    Math.abs(v) <= Math.max(r, e.width / 2) + margin
  );
}
/** Union of broad rock planes and two offset shoulders, with a compact soil apron. */
export function entranceElevation(
  e: CaveEntrance,
  x: number,
  z: number,
): number {
  const p = e.profile;
  if (!p || p.caveEntranceType !== "rocky_mound") return 0;
  const [u, v] = entranceLocal(e, x, z),
    r = p.terrainBlendRadius,
    du = (u - Math.min(13, e.length * 0.4)) / r,
    dv = v / (r * 0.78),
    angle = Math.atan2(dv, du),
    warp =
      1 +
      p.entranceIrregularity *
        (0.15 * Math.sin(angle * 3 + p.phase) +
          0.08 * Math.cos(angle * 5 - p.phase)),
    q = Math.hypot(du, dv) / warp;
  if (q >= 1) return 0;
  const phase = Math.sin(p.phase),
    core = Math.max(
      0,
      Math.min(
        0.96 + du * 0.12 - dv * 0.08,
        1.17 + du * 1.15 + dv * 0.14,
        1.14 - du * 0.92 + dv * 0.12,
        1.15 + dv * 1.3 - du * 0.12,
        1.19 - dv * 1.18 + du * 0.18,
      ),
    );
  const left = Math.max(
    0,
    Math.min(
      0.75 + (u - 8) / 15,
      0.77 - (u - 8) / 12,
      0.75 + (v + 7) / 8,
      0.71 - (v + 7) / 9,
    ),
  );
  const right = Math.max(
    0,
    Math.min(
      0.87 + (u - 16) / 14,
      0.83 - (u - 16) / 13,
      0.8 + (v - 7) / 9,
      0.88 - (v - 7) / 8,
    ),
  );
  const crag = Math.max(
      core,
      left * (1 + phase * 0.14),
      right * (1 - phase * 0.12),
    ),
    apron = (1 - smooth(q)) * 0.22;
  return (
    p.moundHeight * Math.max(apron, crag * (1 - smooth((q - 0.68) / 0.32)))
  );
}
export function entranceSurfaceHeight(
  entrances: readonly CaveEntrance[],
  x: number,
  z: number,
  base: number,
): number {
  let rise = 0;
  for (const e of entrances) rise = Math.max(rise, entranceElevation(e, x, z));
  return base + rise;
}
export function entranceFloor(e: CaveEntrance, u: number): number {
  const p = e.profile!;
  return u < 0
    ? p.approachHeight + (p.floorStart - p.approachHeight) * smooth((u + 8) / 8)
    : p.floorStart + (p.end[1] - 2.5 - p.floorStart) * smooth(u / e.length);
}
/** Irregular arch swept down a walkable path. Negative values are air. */
export function entranceDistance(
  e: CaveEntrance,
  x: number,
  y: number,
  z: number,
): number {
  const p = e.profile!;
  const [u, v] = entranceLocal(e, x, z),
    floor = entranceFloor(e, u),
    phase = p.phase,
    irregular = p.entranceIrregularity;
  const width =
      e.width *
      0.5 *
      (1 +
        irregular *
          (0.07 * Math.sin(u * 0.37 + phase) +
            0.04 * Math.sin(u * 0.7 - phase))),
    lean = irregular * 0.3 * Math.sin(u * 0.23 + phase),
    dy = (y - floor - 2.4) / (p.height - 2.4),
    side = (v - lean) / width;
  // Squashed arch with a broad flat footpath; noise never perturbs its floor.
  const arch =
    (Math.hypot(side, Math.max(0, dy)) - 1) * Math.min(width, p.height - 2.4);
  return Math.max(arch, floor - y, -u - 7, u - e.length - 3);
}

/** Keep the saved graph/ore IDs, replacing only the short exterior connector. */
export function terrainAwareEntrances(
  network: CaveNetwork,
  terrain: TerrainGenerator,
): void {
  if (
    terrain.config.caveEntranceVersion !== 2 ||
    terrain.config.caveLegacyEntranceRegions?.includes(network.region)
  )
    return;
  const options = terrain.config.caveEntranceSettings;
  network.entrances = network.entrances.map((old, index) => {
    const random = seededRandom(old.id + ":terrain-entry:2"),
      endNode = index === 0 ? network.nodes[0] : network.nodes.at(-1);
    if (!endNode) return old;
    const end = endNode.position,
      floorEnd = end[1] - 2.5;
    let best:
      | {
          x: number;
          z: number;
          h: number;
          dx: number;
          dz: number;
          length: number;
          score: number;
        }
      | undefined;
    for (let a = 0; a < 16; a++)
      for (const length of [28, 36, 44]) {
        const angle = (a * Math.PI) / 8,
          dx = Math.cos(angle),
          dz = Math.sin(angle),
          x = end[0] - dx * length,
          z = end[2] - dz * length,
          h = terrain.height(x, z),
          gx = (terrain.height(x + 2, z) - terrain.height(x - 2, z)) / 4,
          gz = (terrain.height(x, z + 2) - terrain.height(x, z - 2)) / 4,
          slope = gx * dx + gz * dz;
        if (
          x < network.origin[0] + 24 ||
          x > network.origin[0] + 488 ||
          z < network.origin[2] + 24 ||
          z > network.origin[2] + 488 ||
          h < terrain.waterLevel(x, z) + 5 ||
          h - floorEnd < 0.5 ||
          h - floorEnd > 7 ||
          slope < 0.22 ||
          slope > 1.1
        )
          continue;
        if (
          [-5, 5].some((v) => {
            const sx = x - dz * v,
              sz = z + dx * v;
            return (
              Math.abs(terrain.height(sx, sz) - h) > 3 ||
              terrain.height(sx, sz) < terrain.waterLevel(sx, sz) + 3
            );
          })
        )
          continue;
        const score =
          slope * 8 - Math.abs(h - floorEnd - 3) * 0.4 - length * 0.015;
        if (!best || score > best.score)
          best = { x, z, h, dx, dz, length, score };
      }
    const hillside =
      options?.caveEntranceType !== "rocky_mound" ? best : undefined;
    const x = hillside ? hillside.x : old.position[0],
      z = hillside ? hillside.z : old.position[2],
      h = terrain.height(x, z),
      length = Math.hypot(end[0] - x, end[2] - z),
      direction: [number, number] = hillside
        ? [hillside.dx, hillside.dz]
        : [(end[0] - x) / length, (end[2] - z) / length];
    const climate = terrain.biomes?.sample(x, z, h, 0),
      snow = climate?.snow ?? 0,
      cold = (climate?.temperature ?? 0.5) < 0.25;
    const rockTint: [number, number, number] =
      snow > 0.25
        ? [0.62, 0.68, 0.68]
        : cold
          ? [0.44, 0.5, 0.51]
          : climate?.name === "Desert"
            ? [0.52, 0.43, 0.31]
            : [0.4, 0.42, 0.36];
    // Forced hillside still falls back safely when no terrain can cover the roof.
    return {
      ...old,
      position: [x, h, z],
      length,
      width: 9 + random() * 2,
      drop: h - 0.25 - floorEnd,
      type: hillside ? "Hillside entrance" : "Rocky crevice",
      profile: {
        version: 2,
        caveEntranceType: hillside ? "hillside" : "rocky_mound",
        direction,
        end: [...end],
        floorStart: h - 0.25,
        approachHeight:
          terrain.height(x - direction[0] * 8, z - direction[1] * 8) - 0.1,
        height: 5.8 + random() * 0.8,
        terrainBlendRadius: Math.max(
          16,
          Math.min(30, options?.terrainBlendRadius ?? 23),
        ),
        entranceIrregularity: Math.max(
          0,
          Math.min(1, options?.entranceIrregularity ?? 0.7),
        ),
        phase: random() * Math.PI * 2,
        moundHeight: 8 + random() * 2,
        rockTint,
        vegetation:
          climate &&
          [
            "Desert",
            "Snowy mountains",
            "Mountains",
            "Tundra",
            "Ocean",
            "Beaches",
          ].includes(climate.name)
            ? 0
            : 1,
      },
    } as CaveEntrance;
  });
}
