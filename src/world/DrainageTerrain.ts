import type { MacroTerrain } from "./MacroTerrain";

/** Complete a sea-level drainage reach to actual open water. The lower envelope
 * can sample a shore up to one lattice cell away; stopping at its node instead
 * creates a blind inland pool, despite labelling it an ocean mouth. */
export function coastalOutlet(
  base: Pick<MacroTerrain, "height">,
  spacing: number,
  sea: number,
): (x: number, z: number) => { x: number; z: number } | null {
  return (x, z) => {
    if (base.height(x, z) <= sea) return null;
    let best: { x: number; z: number } | null = null,
      distance = Infinity;
    for (let dz = -2; dz <= 2; dz++)
      for (let dx = -2; dx <= 2; dx++) {
        const d = dx * dx + dz * dz;
        if (d >= distance) continue;
        const px = x + (dx * spacing) / 2,
          pz = z + (dz * spacing) / 2;
        if (base.height(px, pz) <= sea) {
          best = { x: px, z: pz };
          distance = d;
        }
      }
    return best;
  };
}
/** Conservative, world-space lower envelope for drainage nodes. Neighbouring
 * node footprints overlap along the whole edge, so a river cuts a valley rather
 * than bridging an unsampled depression. This field never changes the surface. */
export function drainageTerrain(
  base: Pick<MacroTerrain, "config" | "height" | "climate">,
  spacing: number,
): Pick<MacroTerrain, "config" | "height" | "climate"> {
  const samples = new Map<string, number>(),
    step = spacing / 2;
  return {
    config: base.config,
    climate: base.climate.bind(base),
    height(x: number, z: number): number {
      let floor = Infinity;
      for (let dz = -2; dz <= 2; dz++)
        for (let dx = -2; dx <= 2; dx++) {
          const ix = Math.round(x / step) + dx,
            iz = Math.round(z / step) + dz,
            key = `${ix},${iz}`;
          let h = samples.get(key);
          if (h === undefined) {
            h = base.height(ix * step, iz * step);
            samples.set(key, h);
            if (samples.size > 32768)
              samples.delete(samples.keys().next().value!);
          }
          // A tiny distance cost drains overlapping minimum footprints towards the
          // actual low point instead of creating several equal-height false lakes.
          floor = Math.min(floor, h + Math.hypot(dx, dz) * step * 0.0001);
        }
      return floor;
    },
  };
}
