import { vehicleSeatPosition } from "./VehicleTransform";
import RAPIER from "@dimforge/rapier3d-compat";
import { groups, Layers } from "../physics/PhysicsWorld";
import type { PlayerController } from "../player/PlayerController";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import type { WaterVolumeSystem } from "../water/WaterVolumeSystem";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type {
  BuildingPlacement,
  PlacementResult,
} from "../building/BuildingTypes";
import { buildingRegistry, type Vec3 } from "../building/BuildingRegistry";
import { profiler } from "../profiling/PerformanceProfiler";
import { vehicleRegistry, type VehicleDefinition } from "./VehicleRegistry";
import { VehicleStore, type VehicleRecord } from "./VehicleStore";
import { VehiclePhysics } from "./VehiclePhysics";
import { InventoryService, makeItem } from "../inventory/InventoryService";
import { itemRegistry } from "../items/ItemRegistry";

import {
  getVehicleStrategy,
  type VehicleMotionContext,
  type VehicleInput,
} from "./VehicleStrategyRegistry";
export { registerVehicleStrategy } from "./VehicleStrategyRegistry";
export type {
  VehicleInput,
  VehicleStrategy,
  VehicleMotionContext,
  VehicleStrategyPreparation,
} from "./VehicleStrategyRegistry";

interface Rider {
  id: string;
  vehicle: string;
  seat: number;
  player: PlayerController;
}
export class VehicleController {
  readonly bodies = new Map<string, VehiclePhysics>();
  readonly riders = new Map<string, Rider>();
  readonly stats = {
    active: 0,
    sleeping: 0,
    physicsMs: 0,
    collisionQueries: 0,
  };
  private savedAt = 0;
  private dirtyMotion = false;
  private elapsed = 0;
  private revision = -1;
  private seed = "";
  constructor(
    readonly store: VehicleStore,
    private physics: PhysicsWorld,
    private water: WaterVolumeSystem,
    private generator: () => TerrainGenerator,
    private support: (x: number, z: number) => boolean,
  ) {
    this.seed = store.seed;
  }
  validatePlacement(p: BuildingPlacement): PlacementResult {
    const d = vehicleRegistry.get(buildingRegistry.get(p.type)?.vehicle ?? "");
    if (!d || !getVehicleStrategy(d.strategy) || this.store.records.size >= 128)
      return {
        ok: false,
        error: "Vehicle unavailable or vehicle limit reached.",
      };
    const w = this.water.query(p.position[0], p.position[1], p.position[2]);
    if (
      d.type === "WATER" &&
      (w.depth < d.collider.half[1] + 0.2 ||
        Math.abs(p.position[1] - w.surfaceHeight) > 0.3)
    )
      return {
        ok: false,
        error: "Place the boat on water at least 0.5 m deep.",
      };
    if (!this.support(p.position[0], p.position[2]))
      return { ok: false, error: "Wait for local terrain collision." };
    const floor = this.generator().height(p.position[0], p.position[2]);
    if (
      d.type === "LAND" &&
      (Math.abs(p.position[1] - floor) > 0.35 || w.depth > 0.5)
    )
      return { ok: false, error: "Place the bicycle on dry terrain." };
    const center = {
      x: p.position[0],
      y: p.position[1] + (d.type === "LAND" ? d.collider.half[1] : -0.05),
      z: p.position[2],
    };
    const hit = this.physics.world.intersectionWithShape(
      center,
      { x: 0, y: Math.sin(p.yaw / 2), z: 0, w: Math.cos(p.yaw / 2) },
      new RAPIER.Cuboid(...d.collider.half),
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      groups(
        Layers.vehicle,
        Layers.obstacle | Layers.building | Layers.vehicle,
      ),
    );
    if (hit) return { ok: false, error: "Vehicle hull is obstructed." };
    for (const x of [-d.collider.half[0], d.collider.half[0]])
      for (const z of [-d.collider.half[2], d.collider.half[2]]) {
        const wx = center.x + x * Math.cos(p.yaw) + z * Math.sin(p.yaw),
          wz = center.z - x * Math.sin(p.yaw) + z * Math.cos(p.yaw);
        if (
          d.type === "WATER" &&
          this.generator().height(wx, wz) > center.y - d.collider.half[1] - 0.02
        )
          return { ok: false, error: "The whole hull needs clear water." };
      }
    return { ok: true };
  }
  enter(
    id: string,
    vehicle: string,
    player: PlayerController,
  ): PlacementResult {
    const p = this.store.records.get(vehicle),
      d = p && vehicleRegistry.get(p.definition);
    if (this.seed !== this.store.seed) {
      this.dispose();
      this.seed = this.store.seed;
    }
    if (
      !p ||
      !d ||
      p.health <= 0 ||
      this.riders.has(id) ||
      !player.enabled ||
      player.stats.health <= 0 ||
      Math.hypot(
        player.position.x - p.position[0],
        player.position.y - p.position[1],
        player.position.z - p.position[2],
      ) > 4
    )
      return { ok: false, error: "Vehicle is out of reach." };
    if (!this.support(p.position[0], p.position[2]))
      return { ok: false, error: "Wait for terrain collision." };
    const delta = {
      x: p.position[0] - player.position.x,
      y: p.position[1] - player.position.y,
      z: p.position[2] - player.position.z,
    };
    if (
      this.physics.world.castRay(
        new RAPIER.Ray(player.position, delta),
        0.95,
        true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        groups(
          Layers.player,
          Layers.terrain | Layers.obstacle | Layers.building,
        ),
        player.collider,
      )
    )
      return { ok: false, error: "Vehicle is behind an obstacle." };
    const seat = d.seats.findIndex(
      (_, seat) =>
        ![...this.riders.values()].some(
          (r) => r.vehicle === vehicle && r.seat === seat,
        ),
    );
    if (seat < 0) return { ok: false, error: "All seats are occupied." };
    if (player.ladder.active) player.ladder.release();
    player.swimming.reset();
    player.setEnabled(false);
    this.riders.set(id, { id, vehicle, seat, player });
    player.mounted = { id: vehicle, seat };
    this.ensure(p);
    this.follow(this.riders.get(id)!);
    return { ok: true };
  }
  pickup(
    id: string,
    vehicle: string,
    player: PlayerController,
    inventory: InventoryService,
    owner = id,
  ): PlacementResult {
    const record = this.store.records.get(vehicle);
    if (
      !record ||
      record.health <= 0 ||
      !player.enabled ||
      player.stats.health <= 0 ||
      player.mounted ||
      this.riders.has(id) ||
      Math.hypot(
        player.position.x - record.position[0],
        player.position.y - record.position[1],
        player.position.z - record.position[2],
      ) > 4
    )
      return { ok: false, error: "Vehicle is out of reach." };
    if (record.owner && record.owner !== owner)
      return { ok: false, error: "Only the owner can pack this vehicle." };
    for (const rider of this.riders.values())
      if (rider.vehicle === vehicle)
        return { ok: false, error: "Everyone must exit the vehicle first." };
    if (Math.hypot(...record.velocity) > 0.75)
      return { ok: false, error: "Stop the vehicle before packing it." };
    if (itemRegistry.get(record.definition)?.placeable?.kind !== "vehicle")
      return { ok: false, error: "This vehicle cannot be packed." };
    const delta = {
      x: record.position[0] - player.position.x,
      y: record.position[1] - player.position.y,
      z: record.position[2] - player.position.z,
    };
    if (
      this.physics.world.castRay(
        new RAPIER.Ray(player.position, delta),
        0.95,
        true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        groups(
          Layers.player,
          Layers.terrain | Layers.obstacle | Layers.building,
        ),
        player.collider,
      )
    )
      return { ok: false, error: "Vehicle is behind an obstacle." };
    const result = inventory.atomic((draft) => {
      const slot = draft.slots.findIndex(
        (item, index) => index < 36 && !item && !inventory.isLocked(index),
      );
      if (slot < 0) return false;
      const item = makeItem(draft, record.definition, 1);
      item.metadata = { vehicleHealth: record.health };
      draft.slots[slot] = item;
      return true;
    }, false);
    if (!result.ok)
      return { ok: false, error: "Make room in your backpack first." };
    // Both authoritative mutations complete before save/change observers run.
    this.store.records.delete(vehicle);
    this.store.previousPoses.delete(vehicle);
    this.bodies.get(vehicle)?.dispose();
    this.bodies.delete(vehicle);
    this.store.revision++;
    this.store.onChange();
    inventory.onChange();
    return { ok: true };
  }
  exit(id: string, force = false): PlacementResult {
    const r = this.riders.get(id);
    if (!r) return { ok: false, error: "Not mounted." };
    const p = this.store.records.get(r.vehicle),
      d = p && vehicleRegistry.get(p.definition),
      body = p && this.bodies.get(p.id);
    if (p && d && body) {
      const offsets: Vec3[] = [
        [d.collider.half[0] + 0.85, 0, 0],
        [-d.collider.half[0] - 0.85, 0, 0],
        [0, 0, d.collider.half[2] + 1],
        [0, 0, -d.collider.half[2] - 1],
      ];
      for (const o of offsets) {
        const x =
            p.position[0] + o[0] * Math.cos(p.yaw) + o[2] * Math.sin(p.yaw),
          z = p.position[2] - o[0] * Math.sin(p.yaw) + o[2] * Math.cos(p.yaw);
        const w = this.water.query(x, p.position[1], z);
        const hit = this.physics.ground(x, z, p.position[1] + 2);
        const floor = hit
          ? p.position[1] + 2 - hit.timeOfImpact
          : this.generator().height(x, z);
        const y = w.depth > 1 ? w.surfaceHeight - 0.1 : floor + 0.1;
        if (Math.abs(y - p.position[1]) > 3 || !body.clearExit(x, y, z))
          continue;
        this.riders.delete(id);
        r.player.mounted = null;
        r.player.teleport(x, y, z);
        return { ok: true };
      }
    }
    if (force) {
      this.riders.delete(id);
      r.player.mounted = null;
      r.player.teleport(
        r.player.position.x,
        r.player.position.y + 1,
        r.player.position.z,
      );
      return { ok: true };
    }
    return { ok: false, error: "No safe exit. Move away from the obstacle." };
  }
  private ensure(p: VehicleRecord): VehiclePhysics {
    let body = this.bodies.get(p.id);
    if (!body) {
      body = new VehiclePhysics(
        this.physics,
        vehicleRegistry.get(p.definition)!,
        p,
      );
      this.bodies.set(p.id, body);
    }
    return body;
  }
  private follow(r: Rider): void {
    const p = this.store.records.get(r.vehicle),
      d = p && vehicleRegistry.get(p.definition);
    if (!p || !d) return;
    const o = d.seats[r.seat].position;
    const pos = vehicleSeatPosition(p, o);
    r.player.previousPosition.copy(r.player.position);
    r.player.position.set(pos.x, pos.y, pos.z);
    r.player.body.setTranslation(pos, true);
    r.player.body.setNextKinematicTranslation(pos);
    r.player.crouching = false;
    r.player.grounded = false;
    r.player.horizontalSpeed = 0;
    r.player.verticalVelocity = 0;
  }
  step(
    dt: number,
    actors: ReadonlyMap<
      string,
      { player: PlayerController; input: VehicleInput }
    >,
  ): void {
    const started = performance.now();
    this.elapsed += dt;
    if (this.seed !== this.store.seed) {
      this.dispose();
      this.seed = this.store.seed;
    }
    if (this.revision !== this.store.revision) {
      for (const [id, body] of this.bodies)
        if (this.store.records.get(id) !== body.record) {
          body.dispose();
          this.bodies.delete(id);
          this.store.previousPoses.delete(id);
        }
      this.revision = this.store.revision;
    }
    for (const [id, r] of this.riders)
      if (
        !actors.has(id) ||
        r.player.stats.health <= 0 ||
        !this.store.records.has(r.vehicle)
      )
        this.exit(id, true);
    let sleeping = 0,
      moved = false;
    for (const p of this.store.records.values()) {
      const d = vehicleRegistry.get(p.definition)!;
      const riders: Rider[] = [];
      for (const r of this.riders.values())
        if (r.vehicle === p.id) riders.push(r);
      let near = riders.length > 0;
      for (const a of actors.values())
        if (
          Math.hypot(
            a.player.position.x - p.position[0],
            a.player.position.z - p.position[2],
          ) < 96
        ) {
          near = true;
          break;
        }
      if (!near) {
        this.store.previousPoses.delete(p.id);
        const body = this.bodies.get(p.id);
        if (body) {
          body.dispose();
          this.bodies.delete(p.id);
        }
        sleeping++;
        continue;
      }
      const body = this.ensure(p);
      // Capture even for sleeping vehicles: retaining an older moving pose
      // would make the render alpha rewind an idle vehicle every physics tick.
      this.store.capturePrevious(p);
      const driver = riders.find((r) => d.seats[r.seat].role === "driver");
      if (!driver && this.elapsed < body.sleepUntil) {
        sleeping++;
        continue;
      }
      if (!driver && Math.hypot(...p.velocity) < 0.02 && d.type === "LAND") {
        body.body.sleep();
        sleeping++;
        continue;
      }
      if (!this.support(p.position[0], p.position[2])) {
        p.velocity = [0, 0, 0];
        continue;
      }
      const w = this.water.query(...p.position);
      if (
        !driver &&
        d.type === "WATER" &&
        Math.hypot(...p.velocity) < 0.02 &&
        Math.hypot(w.flowVelocity.x, w.flowVelocity.z) < 0.005 &&
        w.depth > d.collider.half[1] + 0.12 &&
        Math.abs(p.position[1] - (w.surfaceHeight - 0.05)) < 0.01
      ) {
        body.sleepUntil = this.elapsed + 0.5;
        body.body.sleep();
        sleeping++;
        continue;
      }
      const ground = this.physics.ground(
        p.position[0],
        p.position[2],
        p.position[1] + 3,
      );
      const floor = ground
        ? p.position[1] + 3 - ground.timeOfImpact
        : this.generator().height(p.position[0], p.position[2]);
      const input = driver
        ? actors.get(driver.id)!.input
        : { x: 0, z: 0, jump: false, crouch: false, sprint: false };
      const strategy = getVehicleStrategy(d.strategy);
      const context: VehicleMotionContext = {
        record: p,
        definition: d,
        water: w,
        floor,
        slope: 0,
        driverPresent: !!driver,
      };
      if (strategy?.prepare) {
        strategy.prepare(context, ground, this.physics, this.generator(), body);
      } else {
        context.slope =
          (this.generator().height(
            p.position[0] - Math.sin(p.yaw) * 2,
            p.position[2] - Math.cos(p.yaw) * 2,
          ) -
            floor) /
          2;
      }
      strategy?.step(context, input, dt);
      const speed = Math.hypot(p.velocity[0], p.velocity[2]),
        limit = d.speed * 1.4;
      if (speed > limit) {
        p.velocity[0] *= limit / speed;
        p.velocity[2] *= limit / speed;
      }
      const impact = body.move(p, dt);
      if (impact > 3) p.health = Math.max(0, p.health - (impact - 3) * dt * 5);
      if (p.health <= 0) {
        for (const r of riders) this.exit(r.id, true);
        this.store.records.delete(p.id);
        this.store.previousPoses.delete(p.id);
        this.store.revision++;
        this.store.onChange();
      }
      moved ||= speed > 0.02 || Math.abs(p.velocity[1]) > 0.02;
    }
    for (const r of this.riders.values()) this.follow(r);
    this.dirtyMotion ||= moved;
    if (this.dirtyMotion && this.elapsed - this.savedAt >= 0.5) {
      this.dirtyMotion = false;
      this.savedAt = this.elapsed;
      this.store.onChange();
    }
    this.stats.active = this.bodies.size;
    this.stats.sleeping = sleeping;
    this.stats.physicsMs = performance.now() - started;
    this.stats.collisionQueries = [...this.bodies.values()].reduce(
      (n, b) => n + b.queries,
      0,
    );
    for (const [key, value] of Object.entries(this.stats))
      profiler.setCounter(`vehicles.${key}`, value);
  }
  pause(): void {
    for (const p of this.store.records.values())
      if (this.store.previousPoses.has(p.id)) this.store.capturePrevious(p);
    for (const r of this.riders.values())
      r.player.previousPosition.copy(r.player.position);
  }
  dispose(): void {
    for (const id of [...this.riders.keys()]) this.exit(id, true);
    for (const b of this.bodies.values()) b.dispose();
    this.bodies.clear();
    this.store.previousPoses.clear();
  }
}
