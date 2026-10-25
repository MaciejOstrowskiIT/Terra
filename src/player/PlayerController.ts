import RAPIER from "@dimforge/rapier3d-compat";
import { Vector3 } from "three";
import type { InputManager } from "../core/InputManager";
import {
  groups,
  Layers,
  PLAYER_QUERY,
  type PhysicsWorld,
} from "../physics/PhysicsWorld";
import type { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
import { PlayerStats } from "./PlayerStats";
import { LadderClimbing } from "./LadderClimbing";
import { Swimming, type SwimmingMotion } from "./Swimming";

export const defaultPlayerConfig = {
  standingHeight: 1.8,
  crouchingHeight: 1.1,
  radius: 0.35,
  walkSpeed: 4.5,
  sprintSpeed: 7.5,
  crouchSpeed: 2.2,
  jumpVelocity: 5.5,
  gravity: -9.81,
  acceleration: 16,
  airAcceleration: 4,
};
export interface MovementInput {
  x: number;
  z: number;
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
  ascend?: boolean;
  dive?: boolean;
}
export class PlayerController {
  readonly ladder = new LadderClimbing(this);
  readonly swimming = new Swimming(this);
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly controller: RAPIER.KinematicCharacterController;
  readonly stats: PlayerStats;
  readonly position = new Vector3();
  readonly previousPosition = new Vector3();
  mounted: { id: string; seat: number } | null = null;
  grounded = false;
  crouching = false;
  sprinting = false;
  verticalVelocity = 0;
  horizontalSpeed = 0;
  enabled = false;
  combatSpeedMultiplier = 1;
  private dodgeRemaining = 0;
  private dodgeX = 0;
  private dodgeZ = 0;
  private vx = 0;
  private vz = 0;
  private movement = { x: 0, y: 0, z: 0 };
  private next = { x: 0, y: 0, z: 0 };
  private standingShape: RAPIER.Capsule;
  private crouchingShape: RAPIER.Capsule;
  private rotation = { x: 0, y: 0, z: 0, w: 1 };
  constructor(
    readonly physics: PhysicsWorld,
    private terrain: Pick<TerrainPhysicsManager, "hasSupport">,
    readonly config = { ...defaultPlayerConfig },
    stats = new PlayerStats(),
  ) {
    this.stats = stats;
    this.standingShape = new RAPIER.Capsule(
      config.standingHeight / 2 - config.radius,
      config.radius,
    );
    this.crouchingShape = new RAPIER.Capsule(
      config.crouchingHeight / 2 - config.radius,
      config.radius,
    );
    this.body = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 1000, 0),
    );
    this.collider = physics.world.createCollider(
      RAPIER.ColliderDesc.capsule(
        config.standingHeight / 2 - config.radius,
        config.radius,
      )
        .setCollisionGroups(groups(Layers.player))
        .setFriction(0),
      this.body,
    );
    this.controller = physics.world.createCharacterController(0.025);
    this.controller.setMaxSlopeClimbAngle(Math.PI / 4);
    this.controller.setMinSlopeSlideAngle(Math.PI / 4 + 0.01);
    this.controller.enableAutostep(0.3, 0.2, false);
    this.controller.enableSnapToGround(0.25);
    this.controller.setSlideEnabled(true);
    this.collider.setEnabled(false);
  }
  get height(): number {
    return this.crouching
      ? this.config.crouchingHeight
      : this.config.standingHeight;
  }
  get state(): string {
    if (this.mounted) return this.mounted.seat === 0 ? "Driving" : "Passenger";
    if (!this.enabled) return "Suspended";
    if (this.ladder.active) return "Climbing";
    if (this.swimming.active)
      return this.swimming.submerged ? "Diving" : "Swimming";
    if (this.swimming.wading && this.grounded) return "Wading";
    if (!this.grounded)
      return this.verticalVelocity > 0 ? "Jumping" : "Falling";
    if (this.crouching) return "Crouching";
    if (this.sprinting) return "Sprinting";
    return this.horizontalSpeed > 0.1 ? "Walking" : "Standing";
  }
  static readInput(input: InputManager): MovementInput {
    return {
      x: Math.max(
        -1,
        Math.min(
          1,
          input.touch.x +
            Number(input.down("KeyD")) -
            Number(input.down("KeyA")),
        ),
      ),
      z: Math.max(
        -1,
        Math.min(
          1,
          input.touch.z +
            Number(input.down("KeyS")) -
            Number(input.down("KeyW")),
        ),
      ),
      sprint: input.down("ShiftLeft"),
      crouch: input.down("KeyC"),
      jump: input.consume("Space"),
      ascend: input.down("Space"),
      dive: input.down("ControlLeft") || input.down("KeyC"),
    };
  }
  teleport(x: number, footY: number, z: number): void {
    this.swimming.reset();
    if (this.ladder.active) this.ladder.release();
    this.crouching = false;
    this.collider.setShape(this.standingShape);
    this.next = { x, y: footY + this.height / 2, z };
    this.body.setTranslation(this.next, true);
    this.body.setNextKinematicTranslation(this.next);
    this.physics.world.propagateModifiedBodyPositionsToColliders();
    this.position.set(this.next.x, this.next.y, this.next.z);
    this.previousPosition.copy(this.position);
    this.grounded = false;
    this.resetVelocity();
    this.setEnabled(true);
  }
  setEnabled(value: boolean): void {
    if (!value && this.ladder.active) this.ladder.release();
    this.enabled = value;
    this.collider.setEnabled(value);
    this.resetVelocity();
    this.previousPosition.copy(this.position);
    this.body.setNextKinematicTranslation(this.body.translation());
  }
  private resetVelocity(): void {
    this.dodgeRemaining = 0;
    this.vx = 0;
    this.vz = 0;
    this.verticalVelocity = 0;
    this.horizontalSpeed = 0;
    this.sprinting = false;
  }
  startDodge(x: number, z: number, speed: number, duration: number): void {
    this.dodgeX = x * speed;
    this.dodgeZ = z * speed;
    this.dodgeRemaining = duration;
  }
  cancelDodge(): void {
    this.dodgeRemaining = 0;
  }
  stopMovement(): void {
    this.cancelDodge();
    this.vx = 0;
    this.vz = 0;
    this.horizontalSpeed = 0;
    this.sprinting = false;
  }
  canMoveAt(x: number, z: number): boolean {
    return this.terrain.hasSupport(x, z, this.config.radius + 0.4);
  }
  standUp(): void {
    this.setCrouch(false);
  }
  private setCrouch(wanted: boolean): void {
    if (wanted === this.crouching) return;
    const newHeight = wanted
      ? this.config.crouchingHeight
      : this.config.standingHeight;
    const pos = this.body.translation(),
      y = pos.y + (newHeight - this.height) / 2;
    const shape = wanted ? this.crouchingShape : this.standingShape;
    if (
      !wanted &&
      this.physics.world.intersectionWithShape(
        { x: pos.x, y: y + 0.035, z: pos.z },
        this.rotation,
        shape,
        undefined,
        PLAYER_QUERY,
        this.collider,
        this.body,
      )
    )
      return;
    this.crouching = wanted;
    this.collider.setShape(shape);
    this.next.x = pos.x;
    this.next.y = y;
    this.next.z = pos.z;
    this.body.setTranslation(this.next, true);
    this.body.setNextKinematicTranslation(this.next);
    this.physics.world.propagateModifiedBodyPositionsToColliders();
    this.position.set(pos.x, y, pos.z);
    this.previousPosition.copy(this.position);
  }
  step(dt: number, input: MovementInput, yaw: number, pitch = 0): void {
    if (!this.enabled) return;
    if (this.ladder.step(dt, input, yaw, pitch)) return;
    if (this.swimming.step(dt, input, yaw, pitch)) return;
    this.setCrouch(input.crouch);
    this.previousPosition.copy(this.position);
    const len = Math.hypot(input.x, input.z),
      moving = len > 0;
    this.sprinting =
      input.sprint &&
      moving &&
      this.grounded &&
      !this.crouching &&
      this.stats.canSprint &&
      this.combatSpeedMultiplier >= 1 &&
      this.dodgeRemaining <= 0;
    const speed =
      (this.crouching
        ? this.config.crouchSpeed
        : this.sprinting
          ? this.config.sprintSpeed
          : this.config.walkSpeed) *
      this.combatSpeedMultiplier *
      this.stats.movementMultiplier;
    const x = len ? input.x / len : 0,
      z = len ? input.z / len : 0;
    const targetX = (x * Math.cos(yaw) + z * Math.sin(yaw)) * speed;
    const targetZ = (-x * Math.sin(yaw) + z * Math.cos(yaw)) * speed;
    const blend =
      1 -
      Math.exp(
        -(this.grounded
          ? this.config.acceleration
          : this.config.airAcceleration) * dt,
      );
    const planted =
      this.grounded &&
      !moving &&
      this.dodgeRemaining <= 0 &&
      !this.swimming.wading;
    if (planted) {
      this.vx = 0;
      this.vz = 0;
    } else {
      this.vx += (targetX - this.vx) * blend;
      this.vz += (targetZ - this.vz) * blend;
    }
    if (this.dodgeRemaining > 0) {
      this.vx = this.dodgeX;
      this.vz = this.dodgeZ;
      this.dodgeRemaining = Math.max(0, this.dodgeRemaining - dt);
    }
    if (
      input.jump &&
      this.dodgeRemaining <= 0 &&
      this.grounded &&
      !this.crouching &&
      this.stats.jump()
    ) {
      this.verticalVelocity = this.config.jumpVelocity;
      this.grounded = false;
    }
    if (this.grounded && this.verticalVelocity < 0) this.verticalVelocity = -1;
    this.verticalVelocity = Math.max(
      -50,
      this.verticalVelocity + this.config.gravity * dt,
    );
    const pos = this.body.translation();
    this.movement.x = this.vx * dt;
    this.movement.y = this.verticalVelocity * dt;
    this.movement.z = this.vz * dt;
    if (this.swimming.wading && this.swimming.sample) {
      this.movement.x += this.swimming.sample.flowVelocity.x * 0.2 * dt;
      this.movement.z += this.swimming.sample.flowVelocity.z * 0.2 * dt;
    }
    if (
      !this.terrain.hasSupport(
        pos.x + this.movement.x,
        pos.z + this.movement.z,
        this.config.radius + 0.4,
      )
    ) {
      this.movement.x = 0;
      this.movement.z = 0;
      this.vx = 0;
      this.vz = 0;
    }
    // Pause safely if a reset/loading transition has temporarily removed support.
    if (!this.terrain.hasSupport(pos.x, pos.z, this.config.radius)) {
      this.verticalVelocity = 0;
      return;
    }
    if (this.verticalVelocity > 0) this.controller.disableSnapToGround();
    else this.controller.enableSnapToGround(0.25);
    this.controller.computeColliderMovement(
      this.collider,
      this.movement,
      undefined,
      PLAYER_QUERY,
    );
    const corrected = this.controller.computedMovement(this.movement);
    this.grounded = this.controller.computedGrounded();
    // Keep Rapier's vertical contact/step solving, but discard gravity's lateral
    // projection on a slope when the grounded player has no movement intent.
    if (planted && this.grounded && this.verticalVelocity <= 0) {
      corrected.x = 0;
      corrected.z = 0;
    }
    if (this.grounded && this.verticalVelocity < 0) this.verticalVelocity = -1;
    if (
      corrected.y < this.verticalVelocity * dt - 0.001 &&
      this.verticalVelocity > 0
    )
      this.verticalVelocity = 0;
    this.next.x = pos.x + corrected.x;
    this.next.y = pos.y + corrected.y;
    this.next.z = pos.z + corrected.z;
    this.body.setNextKinematicTranslation(this.next);
    this.horizontalSpeed = Math.hypot(corrected.x, corrected.z) / dt;
    this.stats.step(dt, this.sprinting && this.horizontalSpeed > 0.1);
  }
  afterStep(): void {
    if (this.enabled) {
      const p = this.body.translation();
      this.position.set(p.x, p.y, p.z);
    }
  }
  /** Authoritative movement snapshot used by reconciliation; position is the
   * capsule centre, unlike teleport(), which accepts a foot height. */
  movementSnapshot(): {
    velocityX: number;
    velocityZ: number;
    velocityY: number;
    grounded: boolean;
    crouching: boolean;
    swimming: SwimmingMotion;
    ladderId: string | null;
    ladderPhase: "align" | "climb" | "top" | "bottom";
    ladderCooldown: number;
  } {
    return {
      velocityX: this.vx,
      velocityZ: this.vz,
      velocityY: this.verticalVelocity,
      grounded: this.grounded,
      crouching: this.crouching,
      swimming: this.swimming.motion(),
      ladderId: this.ladder.target?.id ?? null,
      ladderPhase: this.ladder.movementPhase,
      ladderCooldown: this.ladder.reattachDelay,
    };
  }
  restoreMovement(s: {
    x: number;
    y: number;
    z: number;
    velocityX: number;
    velocityZ: number;
    velocityY: number;
    grounded: boolean;
    crouching: boolean;
    swimming?: SwimmingMotion;
    ladderCooldown?: number;
  }): void {
    this.crouching = s.crouching;
    this.collider.setShape(
      s.crouching ? this.crouchingShape : this.standingShape,
    );
    this.next.x = s.x;
    this.next.y = s.y;
    this.next.z = s.z;
    this.body.setTranslation(this.next, true);
    this.body.setNextKinematicTranslation(this.next);
    this.physics.world.propagateModifiedBodyPositionsToColliders();
    this.position.set(s.x, s.y, s.z);
    this.previousPosition.copy(this.position);
    this.vx = s.velocityX;
    this.vz = s.velocityZ;
    this.verticalVelocity = s.velocityY;
    this.grounded = s.grounded;
    if (s.swimming) this.swimming.restoreMotion(s.swimming);
    this.ladder.reattachDelay = Math.max(0, s.ladderCooldown ?? 0);
  }
  dispose(): void {
    this.physics.world.removeCharacterController(this.controller);
    this.physics.world.removeRigidBody(this.body);
  }
}
