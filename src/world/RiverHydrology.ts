import {
  RegionalHydrology,
  type RiverEdge,
  type WaterSample,
} from "./RegionalHydrology";
import type { MacroTerrain } from "./MacroTerrain";
import type { WorldConfig } from "./types";
import type { RiverSettings } from "../water/WaterDefinitions";
import { hashSeed } from "../utils/SeededRandom";
import { lerp, smoothstep } from "../utils/MathUtils";
import { drainageTerrain } from "./DrainageTerrain";
import { riverNodeDepth, riverReachDepth, riverBedDepth } from "./RiverBed";
export interface RiverProfile {
  id: string;
  x: number;
  z: number;
  level: number;
  width: number;
  depth: number;
  vx: number;
  vz: number;
  speed: number;
  t: number;
  distance: number;
  bend: number;
}
interface ReachShape {
  a: number;
  b: number;
  slope: number;
  depthA: number;
  depthB: number;
  phase: number;
}
export interface HydroSample extends WaterSample {
  flowX: number;
  flowZ: number;
  depth: number;
  waterType: "river" | "lake" | "ocean";
  id: string;
}
/** Shared channel cross sections for heightmaps, surfaces and water volumes.
 * V3/V4 terrain stays frozen; V5 adds longitudinal pools/riffles and asymmetric bends. */
export class RiverHydrology extends RegionalHydrology {
  readonly settings: RiverSettings;
  private shapes = new WeakMap<RiverEdge, ReachShape>();
  private get varied(): boolean {
    return this.cfg.waterVersion === 5;
  }
  constructor(
    terrain: MacroTerrain,
    private cfg: WorldConfig,
    private physical = (cfg.waterVersion ?? 3) >= 4,
  ) {
    super(
      physical ? drainageTerrain(terrain, 48) : terrain,
      cfg,
      physical
        ? {
            spacing: 48,
            minFlow: 6,
            maxLakeRadius: 20,
            bend: 5,
            continuousRivers: true,
          }
        : {},
    );
    this.settings = cfg.riverSettings ?? {
      id: "terra:rivers",
      minWidth: 3,
      maxWidth: 30,
      depthScale: 1,
      bankWidth: 12,
      meander: 1,
      flowScale: 1,
    };
  }
  private width(x: number, z: number, flow: number, slope: number): number {
    const variation =
      0.8 +
      (0.4 * hashSeed(`${this.cfg.seed}:river-width:${x},${z}`)) / 4294967296;
    const minimum = this.varied
      ? Math.min(this.settings.maxWidth, Math.max(4.5, this.settings.minWidth))
      : this.settings.minWidth;
    return Math.max(
      minimum,
      Math.min(
        this.settings.maxWidth,
        this.physical ? this.spacing * 0.45 : Infinity,
        ((1.8 + Math.sqrt(flow) * 1.65) * variation) /
          (1 + Math.min(1, slope) * 0.7),
      ),
    );
  }
  private shape(r: RiverEdge): ReachShape {
    const cached = this.shapes.get(r);
    if (cached) return cached;
    const next = this.feature(
        Math.round(r.bx / this.spacing),
        Math.round(r.bz / this.spacing),
      ).river,
      slope = Math.max(0, (r.ah - r.bh) / Math.hypot(r.bx - r.ax, r.bz - r.az)),
      nextSlope = next
        ? Math.max(
            0,
            (next.ah - next.bh) /
              Math.hypot(next.bx - next.ax, next.bz - next.az),
          )
        : slope;
    const a = this.width(r.ax, r.az, r.flow, slope),
      b = this.width(r.bx, r.bz, next?.flow ?? r.flow, nextSlope),
      scale = this.settings.depthScale;
    const shape = {
      a,
      b,
      slope,
      depthA: this.varied
        ? riverNodeDepth(this.cfg.seed, r.ax, r.az, a, r.flow, slope, scale)
        : 0,
      depthB: this.varied
        ? riverNodeDepth(
            this.cfg.seed,
            r.bx,
            r.bz,
            b,
            next?.flow ?? r.flow,
            nextSlope,
            scale,
          )
        : 0,
      phase:
        (hashSeed(`${this.cfg.seed}:river-riffles:${r.ax},${r.az}`) /
          4294967296) *
        Math.PI *
        2,
    };
    this.shapes.set(r, shape);
    return shape;
  }
  profile(r: RiverEdge, x: number, z: number): RiverProfile {
    const dx = r.bx - r.ax,
      dz = r.bz - r.az,
      len = Math.hypot(dx, dz),
      px = -dz / len,
      pz = dx / len,
      bend = r.bend * this.settings.meander;
    let t = Math.max(
      0,
      Math.min(1, ((x - r.ax) * dx + (z - r.az) * dz) / (len * len)),
    );
    for (let i = 0; i < 3; i++) {
      const q = Math.sin(Math.PI * t) * bend,
        dq = Math.cos(Math.PI * t) * Math.PI * bend,
        ddq = -Math.sin(Math.PI * t) * Math.PI * Math.PI * bend;
      const ex = r.ax + dx * t + px * q - x,
        ez = r.az + dz * t + pz * q - z,
        vx = dx + px * dq,
        vz = dz + pz * dq;
      t = Math.max(
        0,
        Math.min(
          1,
          t -
            (ex * vx + ez * vz) /
              Math.max(1, vx * vx + vz * vz + ex * px * ddq + ez * pz * ddq),
        ),
      );
    }
    const q = Math.sin(Math.PI * t) * bend,
      cx = r.ax + dx * t + px * q,
      cz = r.az + dz * t + pz * q;
    const { a, b, slope, depthA, depthB, phase } = this.shape(r);
    // Endpoint values are node-derived. Interior gravel-bar variation vanishes at joins.
    const width = Math.max(
        this.varied
          ? Math.min(
              this.settings.maxWidth,
              Math.max(4.5, this.settings.minWidth),
            )
          : this.settings.minWidth,
        Math.min(
          this.settings.maxWidth,
          lerp(a, b, smoothstep(0, 1, t)) *
            (1 +
              0.09 *
                Math.sin(Math.PI * t) *
                Math.sin(t * 9 + hashSeed(`${r.ax},${r.az}`))),
        ),
      ),
      depth = this.varied
        ? riverReachDepth(depthA, depthB, t, phase, this.settings.depthScale)
        : (0.65 + width * 0.17) * this.settings.depthScale;
    const level = lerp(r.ah, r.bh, Math.min(1, t / r.outletStart)),
      vx = dx + px * Math.cos(Math.PI * t) * Math.PI * bend,
      vz = dz + pz * Math.cos(Math.PI * t) * Math.PI * bend,
      n = Math.hypot(vx, vz);
    return {
      id: `river${this.varied ? 5 : this.physical ? 4 : 3}:${this.cfg.seed}:${r.ax},${r.az}`,
      x: cx,
      z: cz,
      level,
      width,
      depth,
      vx: vx / n,
      vz: vz / n,
      speed: Math.min(
        3.5,
        (0.25 + Math.sqrt(slope) * 3.5) *
          (this.varied ? 0.85 + Math.min(1, 1.5 / depth) * 0.35 : 1) *
          this.settings.flowScale,
      ),
      t,
      distance: Math.hypot(x - cx, z - cz),
      bend: this.varied ? Math.tanh(bend * 0.6) * Math.sin(Math.PI * t) : 0,
    };
  }
  override sample(x: number, z: number, original: number): HydroSample {
    const gx = Math.floor(x / this.spacing),
      gz = Math.floor(z / this.spacing),
      sea = this.cfg.seaLevel;
    let height = original,
      level = sea,
      shore = Infinity,
      river = false,
      flowX = 0,
      flowZ = 0,
      depth = 0,
      id = "ocean",
      waterType: HydroSample["waterType"] = "ocean",
      bankAX: number | undefined,
      bankAZ: number | undefined,
      bankBX: number | undefined,
      bankBZ: number | undefined,
      lake: WaterSample["lake"];
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const { river: r, lake: l } = this.feature(gx + dx, gz + dz);
        if (r) {
          const p = this.profile(r, x, z),
            half = p.width / 2,
            signed = p.distance - half,
            bankWidth =
              this.settings.bankWidth +
              Math.min(24, Math.max(0, p.level - original));
          if (signed < bankWidth) {
            const ratio = p.distance / half,
              lateral = Math.max(
                -1,
                Math.min(1, ((x - p.x) * -p.vz + (z - p.z) * p.vx) / half),
              ),
              localDepth = this.varied
                ? riverBedDepth(p.depth, ratio, lateral, p.bend, x, z)
                : p.depth * (1 - ratio * ratio),
              section =
                ratio <= 1
                  ? (this.varied
                      ? p.level - localDepth
                      : p.level - p.depth + p.depth * ratio * ratio) +
                    0.08 * smoothstep(0.6, 1, ratio)
                  : p.level + 0.08 + signed * 0.3,
              weight = 1 - smoothstep(half, half + bankWidth, p.distance),
              carved = lerp(original, section, weight);
            if (this.physical) height = Math.min(height, carved);
            // Overlapping channels form the same junction; the lowest surface wins at a confluence.
            const waterShore = this.varied
              ? Math.max(signed, section - p.level + 0.025)
              : signed;
            if (
              waterShore <= 0 && shore <= 0
                ? p.level < level - 1e-5 ||
                  (Math.abs(p.level - level) <= 1e-5 && waterShore < shore)
                : waterShore < shore
            ) {
              height = this.physical ? Math.min(height, carved) : carved;
              shore = waterShore;
              level = p.level;
              river = true;
              waterType = "river";
              flowX = p.vx * p.speed;
              flowZ = p.vz * p.speed;
              depth = p.depth;
              id = p.id;
              lake = undefined;
              bankAX = p.x - p.vz * (half + 0.75);
              bankAZ = p.z + p.vx * (half + 0.75);
              bankBX = p.x + p.vz * (half + 0.75);
              bankBZ = p.z - p.vx * (half + 0.75);
            }
          }
        }
        if (l) {
          const angle = Math.atan2((z - l.z) / l.rz, (x - l.x) / l.rx),
            irregular =
              1 +
              0.05 * Math.sin(angle * 5 + l.phase) +
              0.03 * Math.sin(angle * 3 - l.phase),
            rho = Math.hypot((x - l.x) / l.rx, (z - l.z) / l.rz) / irregular,
            signed = (rho - 1) * Math.min(l.rx, l.rz);
          if (signed < 20) {
            const carved = Math.min(
              original,
              lerp(
                original,
                l.level - l.depth + rho * rho * l.depth,
                1 - smoothstep(0, 20, signed),
              ),
            );
            if (
              signed <= 0 && shore <= 0
                ? l.level < level - 1e-5 ||
                  (Math.abs(l.level - level) <= 1e-5 && signed < shore)
                : signed < shore
            ) {
              height = this.physical ? Math.min(height, carved) : carved;
              shore = signed;
              level = l.level;
              river = false;
              waterType = "lake";
              flowX = flowZ = 0;
              depth = l.depth;
              id = `lake${this.varied ? 5 : this.physical ? 4 : 3}:${this.cfg.seed}:${l.x},${l.z}`;
              lake = l;
              bankAX = bankAZ = bankBX = bankBZ = undefined;
            }
          }
        }
      }
    if (height < sea && level <= sea) {
      waterType = "ocean";
      level = sea;
      flowX = flowZ = 0;
    }
    return {
      height,
      level,
      shore,
      river,
      wetland:
        (1 - smoothstep(0, 34, Math.max(0, shore))) *
        (1 - smoothstep(2, 9, Math.abs(height - level))),
      flowX,
      flowZ,
      depth,
      id,
      waterType,
      bankAX,
      bankAZ,
      bankBX,
      bankBZ,
      lake,
    };
  }
}
