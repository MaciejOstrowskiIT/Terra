import RAPIER from "@dimforge/rapier3d-compat";
import { profiler } from "../profiling/PerformanceProfiler";
import { groups, Layers, type PhysicsWorld } from "../physics/PhysicsWorld";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import type { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
import type { AnimalDefinition } from "./AnimalRegistry";
import { wildlifeConfig } from "./AnimalRegistry";
import type { Vec3 } from "../building/BuildingRegistry";
const rotation = { x: 0, y: 0, z: 0, w: 1 };
const obstacles = Layers.obstacle | Layers.building | Layers.interactable;
export interface NavigationState {
  path: Vec3[];
  goal: Vec3 | null;
  blocked: number;
  nextPlan: number;
  revision: number;
  side: number;
}
export const emptyNavigation = (): NavigationState => ({
  path: [],
  goal: null,
  blocked: 0,
  nextPlan: 0,
  revision: -1,
  side: 1,
});
/** Short swept probes first, bounded local A* only when steering cannot find progress. */
export class AnimalNavigation {
  excluded: (x: number, z: number) => boolean = () => false;
  private nextSearch = 0;
  private probes = new Map<string, RAPIER.Cuboid>();
  constructor(
    private physics: PhysicsWorld,
    private terrain: () => TerrainGenerator,
    private solidTerrain: TerrainPhysicsManager,
  ) {}
  safe(point: Vec3, d: AnimalDefinition): boolean {
    if (this.excluded(point[0], point[2])) return false;
    if (!this.solidTerrain.hasSupport(point[0], point[2], d.radius + 0.2))
      return false;
    const h = this.terrain().height(point[0], point[2]);
    return (
      h > this.terrain().waterLevel(point[0], point[2]) + 1 &&
      Math.abs(point[1] - h) < 1
    );
  }
  edge(from: Vec3, to: Vec3, d: AnimalDefinition): boolean {
    const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
    if (
      !this.safe(to, d) ||
      Math.abs(to[1] - from[1]) > Math.max(0.22, length * d.maxSlope)
    )
      return false;
    let probe = this.probes.get(d.id);
    if (!probe) {
      probe = new RAPIER.Cuboid(d.radius, d.height * 0.38, d.radius);
      this.probes.set(d.id, probe);
    }
    const hit = this.physics.world.castShape(
      { x: from[0], y: from[1] + d.height * 0.55, z: from[2] },
      rotation,
      { x: to[0] - from[0], y: to[1] - from[1], z: to[2] - from[2] },
      probe,
      0.025,
      1,
      true,
      undefined,
      groups(Layers.animal, obstacles),
    );
    return !hit;
  }
  direction(
    position: Vec3,
    destination: Vec3,
    d: AnimalDefinition,
    n: NavigationState,
    dt: number,
    now: number,
    revision: number,
  ): [number, number] {
    if (
      n.revision !== revision ||
      (n.goal &&
        Math.hypot(n.goal[0] - destination[0], n.goal[2] - destination[2]) > 5)
    ) {
      n.path = [];
      n.revision = revision;
    }
    while (
      n.path.length &&
      Math.hypot(n.path[0][0] - position[0], n.path[0][2] - position[2]) < 0.75
    )
      n.path.shift();
    const waypoint = n.path[0] ?? destination,
      dx = waypoint[0] - position[0],
      dz = waypoint[2] - position[2],
      distance = Math.hypot(dx, dz);
    if (distance < 0.25) return [0, 0];
    const angle = Math.atan2(dx, dz),
      reach = Math.min(2.1, distance);
    let chosen: [number, number] | null = null;
    for (const offset of [
      0,
      n.side * 0.48,
      -n.side * 0.48,
      n.side * 0.95,
      -n.side * 0.95,
      n.side * 1.5,
      -n.side * 1.5,
    ]) {
      const sx = Math.sin(angle + offset),
        sz = Math.cos(angle + offset),
        x = position[0] + sx * reach,
        z = position[2] + sz * reach,
        to: Vec3 = [x, this.terrain().height(x, z) + 0.06, z];
      if (this.edge(position, to, d)) {
        chosen = [sx, sz];
        if (offset !== 0) n.side = Math.sign(offset);
        break;
      }
    }
    // A diagonal steering result is useful motion, but a persistent detour still warrants a route.
    const direct = chosen && (chosen[0] * dx + chosen[1] * dz) / distance > 0.9;
    if (!direct) n.blocked += dt;
    else n.blocked = Math.max(0, n.blocked - dt * 0.4);
    if (n.blocked > 0.65 && now >= n.nextPlan && now >= this.nextSearch) {
      profiler.count("ai.stuckRecoveryAttempts");
      n.nextPlan = now + 2;
      this.nextSearch = now + wildlifeConfig.pathInterval;
      n.goal = [...destination];
      n.path = this.findPath(position, destination, d);
      if (n.path.length) n.blocked = 0;
    }
    return chosen ?? [0, 0];
  }
  findPath(start: Vec3, destination: Vec3, d: AnimalDefinition): Vec3[] {
    const step = wildlifeConfig.gridSize,
      bound = wildlifeConfig.pathRadius;
    interface Node {
      x: number;
      z: number;
      point: Vec3;
      cost: number;
      estimate: number;
      parent: Node | null;
    }
    const key = (x: number, z: number) => `${x},${z}`,
      points = new Map<string, Vec3>();
    const point = (x: number, z: number): Vec3 => {
      const k = key(x, z);
      let p = points.get(k);
      if (!p) {
        const px = start[0] + x * step,
          pz = start[2] + z * step;
        p = [px, this.terrain().height(px, pz) + 0.06, pz];
        points.set(k, p);
      }
      return p;
    };
    const heuristic = (p: Vec3) =>
      Math.hypot(p[0] - destination[0], p[2] - destination[2]);
    const initial: Node = {
        x: 0,
        z: 0,
        point: start,
        cost: 0,
        estimate: heuristic(start),
        parent: null,
      },
      open = [initial],
      bestCost = new Map([[key(0, 0), 0]]),
      closed = new Set<string>();
    let best = initial;
    for (
      let expanded = 0;
      open.length && expanded < wildlifeConfig.pathNodes;
      expanded++
    ) {
      let index = 0;
      for (let i = 1; i < open.length; i++)
        if (
          open[i].cost + open[i].estimate <
          open[index].cost + open[index].estimate
        )
          index = i;
      const current = open.splice(index, 1)[0],
        k = key(current.x, current.z);
      if (closed.has(k)) {
        expanded--;
        continue;
      }
      closed.add(k);
      if (current.estimate < best.estimate) best = current;
      if (current.estimate < step * 1.2) {
        best = current;
        break;
      }
      for (const [ox, oz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const x = current.x + ox,
          z = current.z + oz,
          k = key(x, z);
        if (Math.abs(x) > bound || Math.abs(z) > bound || closed.has(k))
          continue;
        const next = point(x, z),
          cost =
            current.cost +
            Math.hypot(ox, oz) * step +
            Math.abs(next[1] - current.point[1]);
        if (
          cost >= (bestCost.get(k) ?? Infinity) ||
          !this.edge(current.point, next, d)
        )
          continue;
        bestCost.set(k, cost);
        open.push({
          x,
          z,
          point: next,
          cost,
          estimate: heuristic(next),
          parent: current,
        });
      }
    }
    if (best === initial) return [];
    const path: Vec3[] = [];
    let n: Node | null = best;
    while (n?.parent) {
      path.push(n.point);
      n = n.parent;
    }
    return path.reverse();
  }
}
