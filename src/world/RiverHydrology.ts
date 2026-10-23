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
import { drainageTerrain, coastalOutlet } from "./DrainageTerrain";
import { riverNodeDepth, riverReachDepth, riverBedDepth } from "./RiverBed";
import { RiverChannelField } from "./RiverChannelField";
import { NaturalRiverPath, type RiverDirection } from "./NaturalRiverPath";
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
  bankSkew?: number;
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
  private channels?: RiverChannelField;
  private paths = new WeakMap<RiverEdge, NaturalRiverPath>();
  private inlets = new WeakMap<RiverEdge, readonly RiverEdge[]>();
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
            ...(cfg.waterVersion === 5
              ? {
                  sparseRivers: true,
                  coastalOutlet: coastalOutlet(terrain, 48, cfg.seaLevel),
                }
              : {}),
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
    if (this.varied) this.channels = new RiverChannelField(this, cfg);
  }
  private width(x: number, z: number, flow: number, slope: number): number {
    // Selected-source discharge only grows downstream, including confluences.
    // Local riffles still vary within a reach; node widths no longer jump with
    // an independent random multiplier on every 48 metres of river.
    if (this.varied)
      return Math.max(
        Math.min(this.settings.maxWidth, Math.max(4.5, this.settings.minWidth)),
        Math.min(
          this.settings.maxWidth,
          this.spacing * 0.45,
          3 + Math.sqrt(flow) * 1.8,
        ),
      );
    const random =
      hashSeed(`${this.cfg.seed}:river-width:${x},${z}`) / 4294967296;
    const variation = 0.8 + 0.4 * random;
    return Math.max(
      this.settings.minWidth,
      Math.min(
        this.settings.maxWidth,
        this.physical ? this.spacing * 0.45 : Infinity,
        ((1.8 + Math.sqrt(flow) * 1.65) * variation) /
          (1 + Math.min(1, slope) * 0.7),
      ),
    );
  }
  incoming(r: RiverEdge): readonly RiverEdge[] {
    const cached = this.inlets.get(r);
    if (cached) return cached;
    const x = Math.round(r.ax / this.spacing),
      z = Math.round(r.az / this.spacing),
      result: RiverEdge[] = [];
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const edge = this.feature(x + dx, z + dz).river;
        if (edge && edge.bx === r.ax && edge.bz === r.az) result.push(edge);
      }
    this.inlets.set(r, result);
    return result;
  }
  isHeadwater(r: RiverEdge): boolean {
    return (
      this.varied &&
      r.ah > this.cfg.seaLevel + 0.5 &&
      this.incoming(r).length === 0
    );
  }
  private tangent(r: RiverEdge): RiverDirection {
    const dx = r.bx - r.ax,
      dz = r.bz - r.az,
      len = Math.hypot(dx, dz);
    const dominant = this.incoming(r).reduce<RiverEdge | undefined>(
      (a, b) => (!a || b.flow > a.flow ? b : a),
      undefined,
    );
    if (!dominant) {
      const angle =
        (hashSeed(`${this.cfg.seed}:spring-direction:${r.ax},${r.az}`) /
          4294967296 -
          0.5) *
        0.9;
      return [
        (dx * Math.cos(angle) - dz * Math.sin(angle)) / len,
        (dx * Math.sin(angle) + dz * Math.cos(angle)) / len,
      ];
    }
    const ix = dominant.bx - dominant.ax,
      iz = dominant.bz - dominant.az,
      il = Math.hypot(ix, iz);
    const tx = dx / len + ix / il,
      tz = dz / len + iz / il,
      n = Math.hypot(tx, tz);
    return n > 0.01 ? [tx / n, tz / n] : [dx / len, dz / len];
  }
  private path(r: RiverEdge): NaturalRiverPath {
    let path = this.paths.get(r);
    if (path) return path;
    const dx = r.bx - r.ax,
      dz = r.bz - r.az,
      len = Math.hypot(dx, dz);
    const next = !r.oceanOutlet
      ? this.feature(
          Math.round(r.bx / this.spacing),
          Math.round(r.bz / this.spacing),
        ).river
      : undefined;
    path = new NaturalRiverPath(
      this.cfg.seed,
      r,
      this.tangent(r),
      next ? this.tangent(next) : [dx / len, dz / len],
      this.settings.meander,
    );
    this.paths.set(r, path);
    return path;
  }
  centerAt(r: RiverEdge, t: number): { x: number; z: number } {
    if (this.varied) return this.path(r).at(t);
    const dx = r.bx - r.ax,
      dz = r.bz - r.az,
      len = Math.hypot(dx, dz),
      q = Math.sin(Math.PI * t) * r.bend * this.settings.meander;
    return {
      x: r.ax + dx * t - (dz / len) * q,
      z: r.az + dz * t + (dx / len) * q,
    };
  }
  private naturalProfile(r: RiverEdge, x: number, z: number): RiverProfile {
    const path = this.path(r),
      p = path.closest(x, z),
      { a, b, slope, depthA, depthB, phase } = this.shape(r),
      t = p.t;
    const window = Math.sin(Math.PI * t) ** 2;
    const width = Math.max(
      Math.min(this.settings.maxWidth, Math.max(4.5, this.settings.minWidth)),
      Math.min(
        this.settings.maxWidth,
        lerp(a, b, smoothstep(0, 1, t)) *
          (1 +
            window *
              (0.3 * Math.sin(t * 7 + path.phase) +
                0.13 * Math.sin(t * 17 - path.phase))),
      ),
    );
    const depth = riverReachDepth(
      depthA,
      depthB,
      t,
      phase,
      this.settings.depthScale,
    );
    return {
      ...p,
      id: `river5:${this.cfg.seed}:${r.ax},${r.az}`,
      level: t >= r.outletStart ? r.bh : lerp(r.ah, r.bh, t / r.outletStart),
      width,
      depth,
      speed: Math.min(
        3.5,
        (0.25 + Math.sqrt(slope) * 3.5) *
          (0.85 + Math.min(1, 1.5 / depth) * 0.35) *
          this.settings.flowScale,
      ),
      bend: Math.max(-1, Math.min(1, -p.curvature * width * 2)),
      bankSkew: 0.24 * window * Math.sin(t * 9 + path.phase),
    };
  }
  private shape(r: RiverEdge): ReachShape {
    const cached = this.shapes.get(r);
    if (cached) return cached;
    const next = (this.varied ? r.oceanOutlet : r.ah <= this.cfg.seaLevel)
        ? undefined
        : this.feature(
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
    if (this.varied) return this.naturalProfile(r, x, z);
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
    if (this.channels) return this.channels.sample(x, z, original);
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
