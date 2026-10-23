import { hashSeed } from "../utils/SeededRandom";
import { lerp, smoothstep } from "../utils/MathUtils";
import type { MacroTerrain } from "./MacroTerrain";
import type { WorldConfig } from "./types";
import { SparseRiverNetwork } from "./SparseRiverNetwork";
export interface RiverEdge {
  /** Final non-lattice continuation from the drainage node into open sea. */
  oceanOutlet?: boolean;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  ah: number;
  bh: number;
  width: number;
  flow: number;
  outletStart: number;
  bend: number;
}
export interface Lake {
  x: number;
  z: number;
  level: number;
  rx: number;
  rz: number;
  depth: number;
  phase: number;
}
interface DrainageNode {
  x: number;
  z: number;
  height: number;
  rain: number;
  parent?: [number, number] | null;
  flow: Float64Array;
  paths: Int8Array;
  feature?: { river?: RiverEdge; lake?: Lake };
}
export interface WaterSample {
  height: number;
  level: number;
  shore: number;
  river: boolean;
  wetland: number;
  bankAX?: number;
  bankAZ?: number;
  bankBX?: number;
  bankBZ?: number;
  lake?: Lake;
}
export interface DrainageSettings {
  spacing?: number;
  minFlow?: number;
  maxLakeRadius?: number;
  bend?: number;
  continuousRivers?: boolean;
  sparseRivers?: boolean;
  /** A conservative drainage node can reach sea level before the actual coast. */
  coastalOutlet?: (x: number, z: number) => { x: number; z: number } | null;
}
/** D8 drainage over a world-space lattice. Strictly downhill edges cannot cycle.
 * Legacy catchments use a five-edge horizon; modern rivers select sparse complete
 * source routes. Neither selection depends on chunk boundaries or loading order. */
export class RegionalHydrology {
  readonly spacing: number;
  readonly maxNodes = 8192;
  private nodes = new Map<string, DrainageNode>();
  private network?: SparseRiverNetwork;
  constructor(
    private base: Pick<MacroTerrain, "height" | "climate">,
    private config: WorldConfig,
    private drainage: DrainageSettings = {},
  ) {
    this.spacing = drainage.spacing ?? 192;
    if (drainage.sparseRivers)
      this.network = new SparseRiverNetwork(
        config.seed,
        config.seaLevel,
        (x, z) => this.node(x, z),
        (p) => this.parent(this.node(p.x, p.z)),
      );
  }
  get cachedNodes(): number {
    return this.nodes.size;
  }
  private node(x: number, z: number): DrainageNode {
    const key = `${x},${z}`;
    let n = this.nodes.get(key);
    if (n) return n;
    const h = this.base.height(x * this.spacing, z * this.spacing);
    n = {
      x,
      z,
      height: h,
      rain:
        0.6 + this.base.climate(x * this.spacing, z * this.spacing, h).moisture,
      flow: new Float64Array(6).fill(-1),
      paths: new Int8Array(6).fill(-1),
    };
    this.nodes.set(key, n);
    if (this.nodes.size > this.maxNodes)
      this.nodes.delete(this.nodes.keys().next().value!);
    return n;
  }
  private parent(n: DrainageNode): DrainageNode | null {
    if (n.parent !== undefined)
      return n.parent ? this.node(n.parent[0], n.parent[1]) : null;
    if (n.height <= this.config.seaLevel) {
      n.parent = null;
      return null;
    }
    let best: DrainageNode | null = null,
      gradient = 0;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const other = this.node(n.x + dx, n.z + dz),
          fall = (n.height - other.height) / Math.hypot(dx, dz);
        if (fall > gradient + 1e-8) {
          best = other;
          gradient = fall;
        }
      }
    n.parent = best ? [best.x, best.z] : null;
    return best;
  }
  private flow(n: DrainageNode, depth = 5): number {
    if (n.flow[depth] >= 0) return n.flow[depth];
    let value = n.rain;
    if (depth)
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const other = this.node(n.x + dx, n.z + dz),
            parent = this.parent(other);
          if (parent && parent.x === n.x && parent.z === n.z)
            value += this.flow(other, depth - 1);
        }
    n.flow[depth] = value;
    return value;
  }
  private hasUpstreamPath(n: DrainageNode, depth = 5): boolean {
    if (!depth) return true;
    if (n.paths[depth] >= 0) return n.paths[depth] === 1;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const other = this.node(n.x + dx, n.z + dz),
          parent = this.parent(other);
        if (
          parent &&
          parent.x === n.x &&
          parent.z === n.z &&
          this.hasUpstreamPath(other, depth - 1)
        ) {
          n.paths[depth] = 1;
          return true;
        }
      }
    n.paths[depth] = 0;
    return false;
  }
  feature(x: number, z: number): { river?: RiverEdge; lake?: Lake } {
    const n = this.node(x, z);
    if (n.feature) return n.feature;
    const parent = this.parent(n),
      sea = this.config.seaLevel,
      outlet =
        n.height <= sea
          ? this.drainage.coastalOutlet?.(x * this.spacing, z * this.spacing)
          : null,
      flow =
        n.height > sea || outlet
          ? (this.network?.discharge(x, z) ?? this.flow(n))
          : 0,
      channel = this.network
        ? flow > 0
        : flow >= (this.drainage.minFlow ?? 3.2) ||
          !!(this.drainage.continuousRivers && this.hasUpstreamPath(n)),
      feature: { river?: RiverEdge; lake?: Lake } = {};
    if (
      outlet &&
      (this.network
        ? channel
        : flow >= (this.drainage.minFlow ?? 3.2) || this.hasUpstreamPath(n))
    ) {
      feature.river = {
        oceanOutlet: true,
        ax: x * this.spacing,
        az: z * this.spacing,
        bx: outlet.x,
        bz: outlet.z,
        ah: sea,
        bh: sea,
        width: Math.min(11, 2.3 + Math.sqrt(flow) * 0.65),
        flow,
        outletStart: 1,
        bend: 0,
      };
      n.feature = feature;
      return feature;
    }
    // Modern channels come from complete source-to-terminal plans. Legacy
    // channels retain their original upstream-path continuation rule.
    if (parent && n.height > sea && channel) {
      let outletStart = 1;
      if (!this.parent(parent) && parent.height > sea + 0.25) {
        const rain = this.flow(parent),
          random =
            hashSeed(`${this.config.seed}:lake:${parent.x},${parent.z}`) /
            4294967296,
          radius = Math.min(
            this.drainage.maxLakeRadius ?? 132,
            20 + Math.sqrt(rain) * 11,
          ),
          rx = radius * (0.7 + random * 0.3),
          rz = radius * (0.7 + (1 - random) * 0.3),
          vx = (parent.x - x) * this.spacing,
          vz = (parent.z - z) * this.spacing,
          length = Math.hypot(vx, vz),
          along = 1 / Math.hypot(vx / length / rx, vz / length / rz),
          angle = Math.atan2(-vz / rz, -vx / rx),
          shore =
            1 +
            0.05 * Math.sin(angle * 5 + random * Math.PI * 2) +
            0.03 * Math.sin(angle * 3 - random * Math.PI * 2);
        outletStart = Math.max(0.08, 1 - (along * shore) / length);
      }
      feature.river = {
        ax: x * this.spacing,
        az: z * this.spacing,
        bx: parent.x * this.spacing,
        bz: parent.z * this.spacing,
        ah: Math.max(sea, n.height - 1),
        bh: Math.max(sea, parent.height - 1),
        width: Math.min(11, 2.3 + Math.sqrt(flow) * 0.65),
        flow,
        outletStart,
        bend:
          (hashSeed(`${this.config.seed}:bend:${x},${z}`) / 4294967296 - 0.5) *
          (this.drainage.bend ?? 22),
      };
    } else if (
      !parent &&
      n.height > sea + 0.25 &&
      (!this.network || flow > 0)
    ) {
      const random =
          hashSeed(`${this.config.seed}:lake:${x},${z}`) / 4294967296,
        radius = Math.min(
          this.drainage.maxLakeRadius ?? 132,
          20 + Math.sqrt(flow) * 11,
        );
      feature.lake = {
        x: x * this.spacing,
        z: z * this.spacing,
        level: Math.max(sea, n.height - 1),
        rx: radius * (0.7 + random * 0.3),
        rz: radius * (0.7 + (1 - random) * 0.3),
        depth: 2 + random * 5,
        phase: random * Math.PI * 2,
      };
    }
    n.feature = feature;
    return feature;
  }
  sample(x: number, z: number, original: number): WaterSample {
    const gx = Math.floor(x / this.spacing),
      gz = Math.floor(z / this.spacing),
      sea = this.config.seaLevel;
    let height = original,
      level = sea,
      shore = Infinity,
      river = false,
      bankAX: number | undefined,
      bankAZ: number | undefined,
      bankBX: number | undefined,
      bankBZ: number | undefined,
      lake: Lake | undefined;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const feature = this.feature(gx + dx, gz + dz),
          r = feature.river,
          l = feature.lake;
        if (r) {
          const vx = r.bx - r.ax,
            vz = r.bz - r.az,
            t = Math.max(
              0,
              Math.min(
                1,
                ((x - r.ax) * vx + (z - r.az) * vz) / (vx * vx + vz * vz),
              ),
            ),
            length = Math.hypot(vx, vz),
            meander = Math.sin(t * Math.PI) * r.bend,
            distance = Math.hypot(
              x - r.ax - vx * t + (vz / length) * meander,
              z - r.az - vz * t - (vx / length) * meander,
            ),
            width = r.width * (0.82 + 0.18 * t),
            signed = distance - width;
          if (signed < 32) {
            const water = lerp(r.ah, r.bh, Math.min(1, t / r.outletStart)),
              depth = 1.1 + width * 0.14,
              target = water - depth + (distance / width) ** 2 * depth;
            const carved = lerp(
              original,
              target,
              1 - smoothstep(width, width + 20, distance),
            );
            height = Math.min(height, carved);
            if (signed < shore) {
              shore = signed;
              level = water;
              river = true;
              lake = undefined;
              const cx = r.ax + vx * t - (vz / length) * meander,
                cz = r.az + vz * t + (vx / length) * meander;
              bankAX = cx - (vz / length) * (width + 0.75);
              bankAZ = cz + (vx / length) * (width + 0.75);
              bankBX = cx + (vz / length) * (width + 0.75);
              bankBZ = cz - (vx / length) * (width + 0.75);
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
          if (signed < 32) {
            height = Math.min(
              height,
              lerp(
                original,
                l.level - l.depth + rho * rho * l.depth,
                1 - smoothstep(0, 20, signed),
              ),
            );
            if (signed < shore) {
              shore = signed;
              level = l.level;
              river = false;
              lake = l;
              bankAX = bankAZ = bankBX = bankBZ = undefined;
            }
          }
        }
      }
    return {
      height,
      level,
      shore,
      river,
      wetland:
        (1 - smoothstep(0, 34, Math.max(0, shore))) *
        (1 - smoothstep(2, 9, Math.abs(height - level))),
      bankAX,
      bankAZ,
      bankBX,
      bankBZ,
      lake,
    };
  }
}
