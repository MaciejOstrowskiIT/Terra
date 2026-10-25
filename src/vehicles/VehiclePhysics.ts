import { vehicleRotation as rotation } from "./VehicleTransform";
import RAPIER from "@dimforge/rapier3d-compat";
import {
  groups,
  Layers,
  PLAYER_QUERY,
  type PhysicsWorld,
} from "../physics/PhysicsWorld";
import type { VehicleDefinition } from "./VehicleRegistry";
import type { VehicleRecord } from "./VehicleStore";
export class VehiclePhysics {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  queries = 0;
  sleepUntil = 0;
  constructor(
    readonly physics: PhysicsWorld,
    readonly definition: VehicleDefinition,
    readonly record: VehicleRecord,
  ) {
    const p = record;
    this.body = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(...p.position)
        .setCanSleep(true),
    );
    this.collider = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(...definition.collider.half)
        .setMass(definition.mass)
        .setCollisionGroups(groups(Layers.vehicle))
        .setFriction(0.8),
      this.body,
    );
    this.controller = physics.world.createCharacterController(0.04);
    this.controller.setMaxSlopeClimbAngle(Math.PI / 4);
    this.controller.setMinSlopeSlideAngle(Math.PI / 4);
    this.controller.enableAutostep(0.25, 0.4, false);
    this.sync(p);
  }
  sync(p: VehicleRecord): void {
    this.body.setTranslation(
      { x: p.position[0], y: p.position[1], z: p.position[2] },
      true,
    );
    this.body.setRotation(rotation(p), true);
    this.physics.world.propagateModifiedBodyPositionsToColliders();
  }
  move(p: VehicleRecord, dt: number): number {
    const previous = this.body.rotation();
    const occupied = this.physics.world.intersectionWithShape(
      this.body.translation(),
      rotation(p),
      this.collider.shape,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      groups(
        Layers.vehicle,
        Layers.terrain | Layers.building | Layers.obstacle | Layers.vehicle,
      ),
      this.collider,
    );
    this.queries++;
    if (occupied && this.definition.type === "WATER")
      p.yaw = 2 * Math.atan2(previous.y, previous.w);
    else this.body.setRotation(rotation(p), true);
    const desired = {
      x: p.velocity[0] * dt,
      y: p.velocity[1] * dt,
      z: p.velocity[2] * dt,
    };
    this.queries++;
    this.controller.computeColliderMovement(
      this.collider,
      desired,
      undefined,
      groups(
        Layers.vehicle,
        Layers.terrain |
          Layers.building |
          Layers.obstacle |
          Layers.vehicle |
          Layers.player,
      ),
    );
    const corrected = this.controller.computedMovement();
    const impact =
      Math.hypot(desired.x - corrected.x, desired.z - corrected.z) / dt;
    p.position[0] += corrected.x;
    p.position[1] += corrected.y;
    p.position[2] += corrected.z;
    if (impact > 0.3) {
      p.velocity[0] = corrected.x / dt;
      p.velocity[2] = corrected.z / dt;
    }
    this.body.setNextKinematicTranslation({
      x: p.position[0],
      y: p.position[1],
      z: p.position[2],
    });
    return impact;
  }
  clearExit(x: number, y: number, z: number): boolean {
    this.queries++;
    return (
      this.physics.world.intersectionWithShape(
        { x, y: y + 0.9, z },
        { x: 0, y: 0, z: 0, w: 1 },
        new RAPIER.Capsule(0.55, 0.35),
        undefined,
        PLAYER_QUERY,
        this.collider,
      ) === null
    );
  }
  dispose(): void {
    this.physics.world.removeCharacterController(this.controller);
    this.physics.world.removeRigidBody(this.body);
  }
}
