import type { RiverHydrology } from "../src/world/RiverHydrology";
import type { RiverEdge } from "../src/world/RegionalHydrology";

/** Geometry regressions should follow actual selected rivers, rather than
 * requiring a dense stream at a coordinate intentionally pruned by the planner. */
export function riverFixtures(
  h: RiverHydrology,
  count = 1,
  accepts: (r: RiverEdge) => boolean = (r) => r.ah > 1,
): RiverEdge[] {
  const result: RiverEdge[] = [];
  for (let z = -48; z < 48; z++)
    for (let x = -48; x < 48; x++) {
      const r = h.feature(x, z).river;
      if (r && accepts(r)) result.push(r);
      if (result.length === count) return result;
    }
  throw new Error(`Only ${result.length}/${count} river fixtures found`);
}
