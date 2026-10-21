import { hashSeed } from "../utils/SeededRandom";
import type { RiverEdge } from "./RegionalHydrology";

export type RiverDirection = readonly [number, number];
export const RIVER_PATH_MARGIN = 16;
const random = (key: string) => hashSeed(key) / 4294967296;

/** Seeded Hermite bends with unequal secondary meanders. Compiled once per
 * reach into a short polyline, shared by terrain, water, current and debug views.
 * Endpoints never move; tangents come from the connected drainage graph. */
export class NaturalRiverPath {
  readonly segments = 20;
  private points = new Float64Array((this.segments + 1) * 2);
  readonly phase: number;
  constructor(
    seed: string,
    r: RiverEdge,
    start: RiverDirection,
    end: RiverDirection,
    intensity: number,
  ) {
    const key = `${seed}:river-path:${r.ax},${r.az}`;
    this.phase = random(key + ":phase") * Math.PI * 2;
    const dx = r.bx - r.ax,
      dz = r.bz - r.az,
      length = Math.hypot(dx, dz),
      nx = -dz / length,
      nz = dx / length;
    const align = (v: RiverDirection): RiverDirection =>
      (v[0] * dx + v[1] * dz) / length > 0.15 ? v : [dx / length, dz / length];
    const a = align(start),
      b = align(end),
      strength = Math.min(1, intensity);
    const handle = length * (0.7 + random(key + ":handle") * 0.5);
    const amplitude =
      Math.min(5, length * 0.1) *
      intensity *
      (0.25 + random(key + ":amplitude") * 0.75);
    const asymmetry = random(key + ":skew") * 0.9 - 0.45;
    for (let i = 0; i <= this.segments; i++) {
      const t = i / this.segments,
        t2 = t * t,
        t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1,
        h10 = t3 - 2 * t2 + t,
        h01 = -2 * t3 + 3 * t2,
        h11 = t3 - t2;
      const envelope = 16 * t2 * (1 - t) * (1 - t);
      const wiggle =
        envelope *
        amplitude *
        (Math.sin(t * Math.PI * 2 + this.phase) +
          0.3 * Math.sin(t * Math.PI * 4 - this.phase)) *
        (1 + asymmetry * (t - 0.5));
      const hx =
        h00 * r.ax + h10 * a[0] * handle + h01 * r.bx + h11 * b[0] * handle;
      const hz =
        h00 * r.az + h10 * a[1] * handle + h01 * r.bz + h11 * b[1] * handle;
      // The fixed envelope bounds feature lookups even at sharp tributary joins.
      const x = r.ax + dx * t,
        z = r.az + dz * t;
      this.points[i * 2] =
        x +
        Math.max(
          -RIVER_PATH_MARGIN,
          Math.min(RIVER_PATH_MARGIN, (hx - x) * strength + nx * wiggle),
        );
      this.points[i * 2 + 1] =
        z +
        Math.max(
          -RIVER_PATH_MARGIN,
          Math.min(RIVER_PATH_MARGIN, (hz - z) * strength + nz * wiggle),
        );
    }
    this.points.set([r.ax, r.az], 0);
    this.points.set([r.bx, r.bz], this.segments * 2);
  }

  at(t: number): { x: number; z: number } {
    const scaled = Math.max(0, Math.min(1, t)) * this.segments,
      i = Math.min(this.segments - 1, Math.floor(scaled)),
      u = scaled - i;
    return {
      x: this.points[i * 2] * (1 - u) + this.points[i * 2 + 2] * u,
      z: this.points[i * 2 + 1] * (1 - u) + this.points[i * 2 + 3] * u,
    };
  }

  closest(
    x: number,
    z: number,
  ): {
    x: number;
    z: number;
    t: number;
    vx: number;
    vz: number;
    distance: number;
    curvature: number;
  } {
    let best = Infinity,
      bestI = 0,
      bestU = 0,
      px = 0,
      pz = 0,
      vx = 0,
      vz = 0;
    for (let i = 0; i < this.segments; i++) {
      const ax = this.points[i * 2],
        az = this.points[i * 2 + 1],
        dx = this.points[i * 2 + 2] - ax,
        dz = this.points[i * 2 + 3] - az;
      const u = Math.max(
        0,
        Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)),
      );
      const qx = ax + dx * u,
        qz = az + dz * u,
        d = (x - qx) ** 2 + (z - qz) ** 2;
      if (d < best) {
        best = d;
        bestI = i;
        bestU = u;
        px = qx;
        pz = qz;
        vx = dx;
        vz = dz;
      }
    }
    const length = Math.hypot(vx, vz);
    const before = Math.max(0, bestI - 1),
      after = Math.min(this.segments - 1, bestI + 1);
    const ax = this.points[before * 2 + 2] - this.points[before * 2],
      az = this.points[before * 2 + 3] - this.points[before * 2 + 1];
    const bx = this.points[after * 2 + 2] - this.points[after * 2],
      bz = this.points[after * 2 + 3] - this.points[after * 2 + 1];
    const curvature =
      Math.atan2(ax * bz - az * bx, ax * bx + az * bz) /
      Math.max(0.1, length * (after - before));
    return {
      x: px,
      z: pz,
      t: (bestI + bestU) / this.segments,
      vx: vx / length,
      vz: vz / length,
      distance: Math.sqrt(best),
      curvature,
    };
  }
}
