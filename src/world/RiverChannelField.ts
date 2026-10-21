import type { RiverEdge, Lake } from "./RegionalHydrology";
import type { RiverHydrology, HydroSample } from "./RiverHydrology";
import type { WorldConfig } from "./types";
import { lerp, smoothstep } from "../utils/MathUtils";
import { riverBedDepth } from "./RiverBed";
import { RIVER_PATH_MARGIN } from "./NaturalRiverPath";

type Features = { river?: RiverEdge; lake?: Lake };

/** Spatial support belongs to the whole reach, including its downstream cap and
 * banks. A 3x3 lookup around floor(position/spacing) misses incoming reaches on
 * the positive side of a cell. Cache intersecting bounds, never loading order. */
export class RiverChannelField {
  private neighborhoods = new Map<string, readonly Features[]>();
  constructor(
    private hydro: RiverHydrology,
    private config: WorldConfig,
  ) {}

  private nearby(x: number, z: number): readonly Features[] {
    const h = this.hydro,
      size = h.spacing;
    const gx = Math.floor(x / size),
      gz = Math.floor(z / size),
      key = `${gx},${gz}`;
    const cached = this.neighborhoods.get(key);
    if (cached) return cached;
    const padding =
      h.settings.maxWidth * 0.63 +
      h.settings.bankWidth +
      24 +
      RIVER_PATH_MARGIN;
    const radius = Math.ceil(padding / size),
      features: Features[] = [];
    const intersects = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      pad: number,
    ) =>
      Math.max(ax, bx) + pad >= gx * size &&
      Math.min(ax, bx) - pad <= (gx + 1) * size &&
      Math.max(az, bz) + pad >= gz * size &&
      Math.min(az, bz) - pad <= (gz + 1) * size;
    for (let dz = -radius; dz <= radius + 1; dz++)
      for (let dx = -radius; dx <= radius + 1; dx++) {
        const f = h.feature(gx + dx, gz + dz);
        if (
          f.river &&
          intersects(f.river.ax, f.river.az, f.river.bx, f.river.bz, padding)
        )
          features.push({ river: f.river });
        if (
          f.lake &&
          intersects(
            f.lake.x,
            f.lake.z,
            f.lake.x,
            f.lake.z,
            Math.max(f.lake.rx, f.lake.rz) * 1.08 + 20,
          )
        )
          features.push({ lake: f.lake });
      }
    this.neighborhoods.set(key, features);
    if (this.neighborhoods.size > 256)
      this.neighborhoods.delete(this.neighborhoods.keys().next().value!);
    return features;
  }

  sample(x: number, z: number, original: number): HydroSample {
    const h = this.hydro,
      sea = this.config.seaLevel;
    let height = original,
      level = sea,
      shore = Infinity,
      selectedWet = false;
    let river = false,
      flowX = 0,
      flowZ = 0,
      depth = 0,
      id = "ocean";
    let lake: Lake | undefined,
      waterType: HydroSample["waterType"] = "ocean";
    // Water ownership and terrain union are independent. A dry bank cannot win
    // over a wet tributary, and selecting a tributary cannot undo a lake's bed.
    const select = (distance: number, surface: number, wet: boolean) =>
      wet !== selectedWet
        ? wet
        : wet
          ? surface < level - 1e-5 ||
            (Math.abs(surface - level) <= 1e-5 && distance < shore)
          : distance < shore;
    for (const f of this.nearby(x, z)) {
      if (f.river) {
        const p = h.profile(f.river, x, z),
          side = (x - p.x) * -p.vz + (z - p.z) * p.vx,
          half = (p.width / 2) * (1 + (p.bankSkew ?? 0) * Math.sign(side));
        const signed = p.distance - half,
          bank =
            h.settings.bankWidth +
            Math.min(24, Math.max(0, p.level - original));
        if (signed >= bank) continue;
        const ratio = p.distance / half;
        const lateral = Math.max(
          -1,
          Math.min(1, ((x - p.x) * -p.vz + (z - p.z) * p.vx) / half),
        );
        const section =
          ratio <= 1
            ? p.level -
              riverBedDepth(p.depth, ratio, lateral, p.bend, x, z) +
              0.08 * smoothstep(0.6, 1, ratio)
            : p.level + 0.08 + signed * 0.3;
        height = Math.min(
          height,
          lerp(
            original,
            section,
            1 - smoothstep(half, half + bank, p.distance),
          ),
        );
        const wet = signed <= 0 && section < p.level - 0.025;
        if (!select(signed, p.level, wet)) continue;
        selectedWet = wet;
        shore = signed;
        level = p.level;
        depth = p.depth;
        river = true;
        waterType = "river";
        id = p.id;
        flowX = p.vx * p.speed;
        flowZ = p.vz * p.speed;
        lake = undefined;
      }
      if (f.lake) {
        const l = f.lake,
          angle = Math.atan2((z - l.z) / l.rz, (x - l.x) / l.rx);
        const irregular =
          1 +
          0.05 * Math.sin(angle * 5 + l.phase) +
          0.03 * Math.sin(angle * 3 - l.phase);
        const rho = Math.hypot((x - l.x) / l.rx, (z - l.z) / l.rz) / irregular;
        const signed = (rho - 1) * Math.min(l.rx, l.rz);
        if (signed >= 20) continue;
        const section = l.level - l.depth + rho * rho * l.depth;
        height = Math.min(
          height,
          lerp(original, section, 1 - smoothstep(0, 20, signed)),
        );
        const wet = signed <= 0 && section < l.level - 0.025;
        if (!select(signed, l.level, wet)) continue;
        selectedWet = wet;
        shore = signed;
        level = l.level;
        depth = l.depth;
        river = false;
        waterType = "lake";
        id = `lake5:${this.config.seed}:${l.x},${l.z}`;
        flowX = flowZ = 0;
        lake = l;
      }
    }
    if (level <= sea) {
      waterType = "ocean";
      flowX = flowZ = 0;
    }
    return {
      height,
      level,
      shore,
      river,
      flowX,
      flowZ,
      depth,
      id,
      waterType,
      lake,
      wetland:
        (1 - smoothstep(0, 34, Math.max(0, shore))) *
        (1 - smoothstep(2, 9, Math.abs(height - level))),
    };
  }
}
