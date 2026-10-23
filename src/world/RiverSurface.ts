import type { ContinentalGenerator } from "./ContinentalGenerator";
import type { HydroSample } from "./RiverHydrology";
import { WATER_CLEARANCE } from "./WaterField";
/** Clips water against the same triangulated height grid used by terrain physics. */
export function riverSurface(
  g: ContinentalGenerator,
  cx: number,
  cz: number,
  n: number,
): { positions: Float32Array; attributes: Float32Array; hasChannel: boolean } {
  const size = g.config.chunkSize,
    grid: number[][] = [],
    positions: number[] = [],
    attributes: number[] = [];
  let hasChannel = false;
  for (let z = 0; z <= n; z++)
    for (let x = 0; x <= n; x++) {
      const s = (
        g.waterField && n === size / g.waterField.step
          ? g.waterField.vertex(cx * n + x, cz * n + z)
          : g.waterPoint((cx + x / n) * size, (cz + z / n) * size)
      ) as HydroSample;
      // Sea-level mouths are rendered by the ocean, but their carved bed must
      // retain the same collision grid as inland reaches at every terrain LOD.
      hasChannel ||= Boolean(g.waterField && (s.river || s.lake));
      // Keep independent half-spaces. Interpolating their minimum can erase a
      // wet interior when different constraints reject each of the three corners.
      grid.push([
        (x / n) * size,
        s.level,
        (z / n) * size,
        Math.max(-10000, -s.shore),
        s.flowX ?? 0,
        s.flowZ ?? 0,
        s.level - s.height - WATER_CLEARANCE,
        s.level - g.config.seaLevel,
      ]);
    }
  const clip = (triangle: number[][]) => {
    if (triangle.every((v) => v[7] <= 0)) return; // The existing ocean plane owns sea-level-only faces.
    let polygon = triangle;
    for (const constraint of [3, 6, 7]) {
      const clipped: number[][] = [];
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i],
          b = polygon[(i + 1) % polygon.length];
        if (a[constraint] >= 0) clipped.push(a);
        if (a[constraint] >= 0 !== b[constraint] >= 0) {
          const t = a[constraint] / (a[constraint] - b[constraint]);
          clipped.push(a.map((v, k) => v + (b[k] - v) * t));
        }
      }
      polygon = clipped;
      if (polygon.length < 3) return;
    }
    for (let i = 1; i < polygon.length - 1; i++) {
      const a = polygon[0],
        b = polygon[i],
        c = polygon[i + 1],
        area = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
      if (Math.abs(area) < 1e-9) continue;
      for (const v of [a, b, c]) {
        positions.push(v[0], v[1], v[2]);
        attributes.push(v[4], v[5], Math.max(0, v[6] + WATER_CLEARANCE));
      }
    }
  };
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      const a = z * (n + 1) + x,
        d = a + n + 1;
      clip([grid[a], grid[d], grid[a + 1]]);
      clip([grid[a + 1], grid[d], grid[d + 1]]);
    }
  return {
    positions: new Float32Array(positions),
    attributes: new Float32Array(attributes),
    hasChannel,
  };
}
