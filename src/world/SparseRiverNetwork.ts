import { hashSeed } from "../utils/SeededRandom";

export interface DrainagePoint {
  x: number;
  z: number;
  height: number;
}
interface RoutePoint {
  x: number;
  z: number;
  flow: number;
}

/** One spring per large catchment tile, rather than a river on every drainage
 * branch. Complete source-to-terminal routes are selected before publishing any
 * edges. Their bounded footprints make nine neighbouring plans sufficient for
 * every query, independently of generation order and cache eviction. */
export class SparseRiverNetwork {
  readonly tileSize = 24;
  private plans = new Map<string, ReadonlyMap<string, RoutePoint>>();
  private flows = new Map<string, number>();
  constructor(
    private seed: string,
    private sea: number,
    private point: (x: number, z: number) => DrainagePoint,
    private downstream: (point: DrainagePoint) => DrainagePoint | null,
  ) {}

  discharge(x: number, z: number): number {
    const key = `${x},${z}`;
    const cached = this.flows.get(key);
    if (cached !== undefined) return cached;
    const tx = Math.floor(x / this.tileSize),
      tz = Math.floor(z / this.tileSize);
    let flow = 0;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++)
        flow += this.plan(tx + dx, tz + dz).get(key)?.flow ?? 0;
    this.flows.set(key, flow);
    if (this.flows.size > 8192)
      this.flows.delete(this.flows.keys().next().value!);
    return flow;
  }

  private plan(tx: number, tz: number): ReadonlyMap<string, RoutePoint> {
    const key = `${tx},${tz}`;
    const cached = this.plans.get(key);
    if (cached) return cached;
    const size = this.tileSize;
    let best: RoutePoint[] = [],
      bestScore = 0;
    for (let candidate = 0; candidate < 3; candidate++) {
      const random = (axis: string) =>
        hashSeed(`${this.seed}:main-river:${tx},${tz}:${candidate}:${axis}`) /
        4294967296;
      let node = this.point(
        tx * size + Math.floor(size * (0.2 + random("x") * 0.6)),
        tz * size + Math.floor(size * (0.2 + random("z") * 0.6)),
      );
      if (node.height < this.sea + 5) continue;
      const sourceHeight = node.height,
        route: RoutePoint[] = [];
      let distance = 0,
        complete = false;
      for (let step = 0; step < 192; step++) {
        // Reject the entire route if it leaves its known query footprint.
        if (
          node.x < (tx - 1) * size ||
          node.x >= (tx + 2) * size ||
          node.z < (tz - 1) * size ||
          node.z >= (tz + 2) * size
        )
          break;
        route.push({ x: node.x, z: node.z, flow: 3 + distance * 0.7 });
        const next = this.downstream(node);
        if (!next) {
          complete = true;
          break;
        }
        distance += Math.hypot(next.x - node.x, next.z - node.z);
        node = next;
      }
      // Prefer a long main stem. Short hillside drains remain dry terrain.
      const score =
        distance * (0.85 + random("rank") * 0.3) +
        Math.min(40, sourceHeight - node.height) * 0.1;
      if (complete && distance >= 10 && score > bestScore) {
        best = route;
        bestScore = score;
      }
    }
    const plan = new Map(best.map((p) => [`${p.x},${p.z}`, p]));
    this.plans.set(key, plan);
    if (this.plans.size > 128)
      this.plans.delete(this.plans.keys().next().value!);
    return plan;
  }
}
