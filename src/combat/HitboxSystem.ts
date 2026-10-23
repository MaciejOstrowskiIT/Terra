import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { groups, Layers, type PhysicsWorld } from "../physics/PhysicsWorld";
import type { AnimalAIController } from "../wildlife/AnimalAIController";
import type { HitLocation } from "./CombatTypes";
import type { Vec3 } from "../building/BuildingRegistry";
export interface CombatHit {
  id: string;
  kind: "animal" | "structure" | "solid" | "carcass";
  location: HitLocation;
  point: Vec3;
  distance: number;
}
/** Simulation-facing contracts also implemented by the headless server. */
export interface HitboxAnimal {
  readonly id: string;
  readonly position: Vec3;
  readonly ai: Pick<AnimalAIController, "definition" | "yaw" | "record">;
}
export interface HitboxAnimals {
  readonly active: ReadonlyMap<string, HitboxAnimal>;
}
export interface HitboxBuildings {
  readonly physics: { readonly colliderOwners: ReadonlyMap<number, string> };
}
const profiles = {
  deer: { headY: 1.9, forward: 0.9, headRadius: 0.22, legY: 0.45 },
  boar: { headY: 0.7, forward: 0.85, headRadius: 0.29, legY: 0.17 },
  wolf: { headY: 1.17, forward: 0.94, headRadius: 0.23, legY: 0.3 },
  rabbit: { headY: 0.49, forward: 0.35, headRadius: 0.17, legY: 0.09 },
};
/** Virtual oriented hit volumes. Solid sweeps always compete with body hits. */
export class HitboxSystem {
  private direction = new THREE.Vector3();
  private sphere = new RAPIER.Ball(0.035);
  private rotation = { x: 0, y: 0, z: 0, w: 1 };
  private origin = { x: 0, y: 0, z: 0 };
  private motion = new Map<string, Vec3>();
  private localFrom = new THREE.Vector3();
  private localTo = new THREE.Vector3();
  private bestT = Infinity;
  private bestLocation: HitLocation = "torso";
  debugSegments: { from: Vec3; to: Vec3; hit: boolean }[] = [];
  debug = false;
  constructor(
    private physics: PhysicsWorld,
    private animals: HitboxAnimals,
    private buildings: HitboxBuildings,
    private player: RAPIER.Collider,
  ) {}
  /** Capture after combat queries, before this tick's animal motor. Reuse buffers across ticks. */
  captureMotion(): void {
    for (const id of this.motion.keys())
      if (!this.animals.active.has(id)) this.motion.delete(id);
    for (const a of this.animals.active.values()) {
      let p = this.motion.get(a.id);
      if (!p) {
        p = [...a.position];
        this.motion.set(a.id, p);
      } else {
        p[0] = a.position[0];
        p[1] = a.position[1];
        p[2] = a.position[2];
      }
    }
  }
  clear(): void {
    this.motion.clear();
    this.debugSegments.length = 0;
  }
  private ellipsoid(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    padding: number,
    location: HitLocation,
  ): void {
    rx += padding;
    ry += padding;
    rz += padding;
    const f = this.localFrom,
      t = this.localTo,
      ox = (f.x - x) / rx,
      oy = (f.y - y) / ry,
      oz = (f.z - z) / rz,
      dx = (t.x - f.x) / rx,
      dy = (t.y - f.y) / ry,
      dz = (t.z - f.z) / rz;
    const a = dx * dx + dy * dy + dz * dz,
      b = 2 * (ox * dx + oy * dy + oz * dz),
      cc = ox * ox + oy * oy + oz * oz - 1;
    let hit = Infinity;
    if (cc <= 0) hit = 0;
    else if (a > 1e-10) {
      const disc = b * b - 4 * a * cc;
      if (disc >= 0) {
        const u = (-b - Math.sqrt(disc)) / (2 * a);
        if (u >= 0 && u <= 1) hit = u;
      }
    }
    if (hit < this.bestT) {
      this.bestT = hit;
      this.bestLocation = location;
    }
  }
  private animalHit(
    from: Vec3,
    to: Vec3,
    a: HitboxAnimal,
    padding: number,
    moving: boolean,
  ): void {
    const p = a.position,
      previous = moving ? (this.motion.get(a.id) ?? p) : p,
      d = a.ai.definition,
      yaw = a.ai.yaw,
      c = Math.cos(yaw),
      s = Math.sin(yaw),
      r = d.radius;
    // Transform each endpoint relative to the animal at that endpoint's time.
    const fx = from[0] - previous[0],
      fz = from[2] - previous[2],
      tx = to[0] - p[0],
      tz = to[2] - p[2];
    this.localFrom.set(fx * c - fz * s, from[1] - previous[1], fx * s + fz * c);
    this.localTo.set(tx * c - tz * s, to[1] - p[1], tx * s + tz * c);
    this.bestT = Infinity;
    if (a.ai.record.dead) {
      this.ellipsoid(0, 0.3, 0, r * 1.6, 0.3, r * 1.8, padding, "torso");
      return;
    }
    const profile = profiles[d.id];
    this.ellipsoid(
      0,
      profile.headY,
      profile.forward,
      profile.headRadius,
      profile.headRadius,
      profile.headRadius * 1.3,
      padding,
      "head",
    );
    this.ellipsoid(
      0,
      d.height * 0.58,
      0,
      r,
      d.height * 0.24,
      d.id === "rabbit" ? 0.34 : 0.72,
      padding,
      "torso",
    );
    const legZ = d.id === "rabbit" ? 0.2 : 0.44;
    for (let side = -1; side <= 1; side += 2)
      for (let end = -1; end <= 1; end += 2)
        this.ellipsoid(
          side * r * 0.65,
          profile.legY,
          end * legZ,
          r * 0.26,
          profile.legY + 0.05,
          r * 0.3,
          padding,
          "limbs",
        );
  }
  trace(
    from: Vec3,
    to: Vec3,
    padding = 0.035,
    moving = true,
  ): CombatHit | null {
    const dx = to[0] - from[0],
      dy = to[1] - from[1],
      dz = to[2] - from[2],
      length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return null;
    this.direction.set(dx / length, dy / length, dz / length);
    this.origin.x = from[0];
    this.origin.y = from[1];
    this.origin.z = from[2];
    const solid = this.physics.world.castShape(
      this.origin,
      this.rotation,
      this.direction,
      this.sphere,
      0,
      length,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      groups(
        Layers.player,
        Layers.terrain |
          Layers.obstacle |
          Layers.building |
          Layers.interactable,
      ),
      this.player,
    );
    let id = "",
      kind: CombatHit["kind"] = "solid",
      location: HitLocation = "torso",
      closest = solid?.time_of_impact ?? length + 1,
      found = Boolean(solid);
    if (solid) {
      const owner = this.buildings.physics.colliderOwners.get(
        solid.collider.handle,
      );
      id = owner ?? "";
      kind = owner ? "structure" : "solid";
    }
    for (const a of this.animals.active.values()) {
      if (
        Math.hypot(
          a.position[0] - (from[0] + to[0]) * 0.5,
          a.position[2] - (from[2] + to[2]) * 0.5,
        ) >
        length * 0.5 + 3
      )
        continue;
      this.animalHit(from, to, a, padding, moving);
      if (this.bestT * length >= closest) continue;
      closest = this.bestT * length;
      id = a.id;
      kind = a.ai.record.dead ? "carcass" : "animal";
      location = this.bestLocation;
      found = true;
    }
    if (this.debug) {
      this.debugSegments.push({ from: [...from], to: [...to], hit: found });
      if (this.debugSegments.length > 30) this.debugSegments.shift();
    }
    return found
      ? {
          id,
          kind,
          location,
          distance: closest,
          point: [
            from[0] + this.direction.x * closest,
            from[1] + this.direction.y * closest,
            from[2] + this.direction.z * closest,
          ],
        }
      : null;
  }
  playerLocation(position: Vec3, feet: Vec3, height: number): HitLocation {
    const y = position[1] - feet[1];
    return y > height * 0.8 ? "head" : y < height * 0.38 ? "limbs" : "torso";
  }
}
