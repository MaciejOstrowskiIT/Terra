import type { CaveNetwork, CavePrimitive } from "./CaveTypes";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import { createNoise3D } from "simplex-noise";
import { seededRandom } from "../utils/SeededRandom";
import {
  entranceTunnelBounds,
  entranceDistance,
  entranceInfluence,
  entranceLocal,
  entranceSurfaceHeight,
} from "./CaveEntrance";
export const CAVE_BLOCK = 16,
  CAVE_STEP = 2;
export function primitiveDistance(
  p: CavePrimitive,
  x: number,
  y: number,
  z: number,
): number {
  const ax = p.a[0],
    ay = p.a[1] / p.scale,
    az = p.a[2],
    dx = p.b[0] - ax,
    dy = p.b[1] / p.scale - ay,
    dz = p.b[2] - az,
    px = x - ax,
    py = y / p.scale - ay,
    pz = z - az,
    t = Math.max(
      0,
      Math.min(
        1,
        (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz || 1),
      ),
    );
  // Flatten the traversable bottom instead of trapping players in deep spherical bowls.
  return Math.max(
    Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - p.radius,
    p.a[1] + (p.b[1] - p.a[1]) * t - 2.5 - y,
  );
}
export function entranceContains(
  e: CaveNetwork["entrances"][number],
  x: number,
  z: number,
  margin = 0,
): boolean {
  const [u, v] = entranceLocal(e, x, z);
  return (
    u >= -(e.profile ? 7 : 0) - margin &&
    u <= e.length + margin &&
    Math.abs(v) <= e.width / 2 + margin
  );
}
/** Negative is breathable void; positive is rock. Shared world-grid evaluation prevents seams. */
export class CaveField {
  readonly blocks = new Map<string, CavePrimitive[]>();
  private heights = new Map<string, number>();
  private noise;
  private floorPaths: { a: number[]; b: number[] }[] = [];
  constructor(
    readonly network: CaveNetwork,
    private terrain: Pick<TerrainGenerator, "height">,
  ) {
    this.noise = createNoise3D(seededRandom(network.id + ":rock3d"));
    for (const edge of network.edges)
      if (!edge.shaft)
        for (let i = 1; i < edge.points.length; i++)
          this.floorPaths.push({ a: edge.points[i - 1], b: edge.points[i] });
    for (const p of network.primitives) {
      const r = p.radius + 0.6;
      this.addBounds(
        Math.min(p.a[0], p.b[0]) - r,
        Math.max(p.a[0], p.b[0]) + r,
        Math.min(p.a[1], p.b[1]) - r * p.scale,
        Math.max(p.a[1], p.b[1]) + r * p.scale,
        Math.min(p.a[2], p.b[2]) - r,
        Math.max(p.a[2], p.b[2]) + r,
        p,
      );
    }
    for (const e of network.entrances) {
      if (e.profile) {
        const b = entranceTunnelBounds(e);
        this.addBounds(
          b.x0,
          b.x1,
          Math.min(e.profile.end[1] - 8, e.profile.approachHeight - 4),
          Math.max(e.profile.end[1] + 8, e.position[1] + e.profile.height + 4),
          b.z0,
          b.z1,
        );
      } else
        this.addBounds(
          e.position[0] - 2,
          e.position[0] + e.length + 2,
          e.position[1] - e.drop - 14,
          e.position[1] + 12,
          e.position[2] - e.width / 2 - 2,
          e.position[2] + e.width / 2 + 2,
        );
    }
  }
  private addBounds(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    p?: CavePrimitive,
  ): void {
    for (let z = Math.floor(z0 / 16); z <= Math.floor(z1 / 16); z++)
      for (let y = Math.floor(y0 / 16); y <= Math.floor(y1 / 16); y++)
        for (let x = Math.floor(x0 / 16); x <= Math.floor(x1 / 16); x++) {
          const key = `${x},${y},${z}`,
            list = this.blocks.get(key) ?? [];
          if (p) list.push(p);
          this.blocks.set(key, list);
        }
  }
  height(x: number, z: number): number {
    const key = `${x},${z}`;
    let h = this.heights.get(key);
    if (h === undefined) {
      h = entranceSurfaceHeight(
        this.network.entrances,
        x,
        z,
        this.terrain.height(x, z),
      );
      this.heights.set(key, h);
      if (this.heights.size > 4096)
        this.heights.delete(this.heights.keys().next().value!);
    }
    return h;
  }
  density(x: number, y: number, z: number): number {
    let distance = 100;
    for (const p of this.blocks.get(
      `${Math.floor(x / 16)},${Math.floor(y / 16)},${Math.floor(z / 16)}`,
    ) ?? [])
      distance = Math.min(distance, primitiveDistance(p, x, y, z));
    const inShaft = this.network.edges.some((edge) => {
      if (!edge.shaft) return false;
      const a = edge.points[0],
        b = edge.points[edge.points.length - 1],
        t = Math.max(0, Math.min(1, (y - a[1]) / (b[1] - a[1] || 1)));
      return (
        y >= Math.min(a[1], b[1]) - 2 &&
        y <= Math.max(a[1], b[1]) + 2 &&
        Math.hypot(x - a[0] - (b[0] - a[0]) * t, z - a[2] - (b[2] - a[2]) * t) <
          edge.radius * 0.94
      );
    });
    if (distance < 1 && !inShaft) {
      let height = 0,
        total = 0;
      for (const p of this.floorPaths) {
        const dx = p.b[0] - p.a[0],
          dz = p.b[2] - p.a[2],
          t = Math.max(
            0,
            Math.min(
              1,
              ((x - p.a[0]) * dx + (z - p.a[2]) * dz) /
                (dx * dx + dz * dz || 1),
            ),
          ),
          px = p.a[0] + dx * t,
          py = p.a[1] + (p.b[1] - p.a[1]) * t,
          pz = p.a[2] + dz * t,
          d = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2 + 1,
          w = 1 / (d * d * d);
        height += py * w;
        total += w;
      }
      if (total > 0) distance = Math.max(distance, height / total - 2.5 - y);
    }
    distance += this.noise(x * 0.12, y * 0.16, z * 0.12) * 0.22;
    for (const e of this.network.entrances) {
      if (e.profile) {
        if (!entranceInfluence(e, x, z)) continue;
        distance = Math.min(
          distance,
          entranceDistance(e, x, y, z),
          this.height(x, z) - y,
        );
        continue;
      }
      if (!entranceContains(e, x, z, 4)) continue;
      const t = Math.max(0, Math.min(1, (x - e.position[0]) / e.length)),
        floor = this.height(x, z) - e.drop * t * t * (3 - 2 * t),
        ramp = Math.max(
          e.position[0] - x,
          x - e.position[0] - e.length,
          Math.abs(z - e.position[2]) - e.width / 2,
          floor - y,
        );
      distance = Math.min(distance, ramp);
      distance = Math.min(distance, this.height(x, z) - y);
    }
    return distance;
  }
  ground(x: number, z: number, from: number): number {
    let prev = this.density(x, from, z),
      last = from;
    for (let y = from - 0.25; y > from - 35; y -= 0.25) {
      const value = this.density(x, y, z);
      if (value >= 0 && prev < 0)
        return last + ((y - last) * -prev) / (value - prev);
      prev = value;
      last = y;
    }
    return from;
  }
  ceiling(x: number, z: number, from: number): number {
    for (let y = from + 0.5; y < from + 25; y += 0.5)
      if (this.density(x, y, z) > 0) return y;
    return from + 20;
  }
}
