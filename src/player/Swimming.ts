import type {
  WaterVolumeSystem,
  WaterSample,
} from "../water/WaterVolumeSystem";
import type { PlayerController, MovementInput } from "./PlayerController";
import { PLAYER_QUERY } from "../physics/PhysicsWorld";
import { profiler } from "../profiling/PerformanceProfiler";
export const swimmingConfig = {
  wadeDepth: 0.4,
  enterDepth: 1.3,
  exitDepth: 1.05,
  speed: 2.5,
  diveSpeed: 2,
  sprintSpeed: 3.5,
  verticalSpeed: 1.8,
  sprintDrain: 12,
  currentResponse: 2,
};
export interface SwimmingMotion {
  active: boolean;
  wading: boolean;
  submerged: boolean;
  flowX: number;
  flowZ: number;
  vy: number;
}
/** A mode of the existing KCC, sharing its capsule, collisions, stamina and fixed step. */
export class Swimming {
  motion(): SwimmingMotion {
    return {
      active: this.active,
      wading: this.wading,
      submerged: this.submerged,
      flowX: this.flowX,
      flowZ: this.flowZ,
      vy: this.vy,
    };
  }
  restoreMotion(s: SwimmingMotion): void {
    this.active = s.active;
    this.wading = s.wading;
    this.submerged = s.submerged;
    this.flowX = s.flowX;
    this.flowZ = s.flowZ;
    this.vy = s.vy;
    if (s.active) {
      this.p.controller.disableAutostep();
      this.p.controller.disableSnapToGround();
    } else {
      this.p.controller.enableAutostep(0.3, 0.2, false);
      this.p.controller.enableSnapToGround(0.25);
    }
  }
  water?: WaterVolumeSystem;
  active = false;
  wading = false;
  submerged = false;
  paused = false;
  sample: WaterSample | null = null;
  readonly config = { ...swimmingConfig };
  private flowX = 0;
  private flowZ = 0;
  private vy = 0;
  private move = { x: 0, y: 0, z: 0 };
  private next = { x: 0, y: 0, z: 0 };
  constructor(private p: PlayerController) {}
  reset(): void {
    this.active = this.wading = this.submerged = false;
    this.flowX = this.flowZ = this.vy = 0;
  }
  step(dt: number, input: MovementInput, yaw: number, pitch: number): boolean {
    const p = this.p;
    if (!this.water) return false;
    const start = performance.now(),
      pos = p.body.translation(),
      feet = pos.y - p.height / 2,
      s = this.water.query(pos.x, feet + 0.1, pos.z);
    this.sample = s;
    this.submerged =
      s.depth > 0 && feet + p.height - 0.18 < s.surfaceHeight - 0.05;
    this.wading = s.depth > 0 && s.surfaceHeight - feet > this.config.wadeDepth;
    const wanted =
      s.depth >=
        (this.active ? this.config.exitDepth : this.config.enterDepth) &&
      s.surfaceHeight - feet >= (this.active ? 1 : 1.25);
    if (!wanted) {
      if (this.active) {
        p.controller.enableAutostep(0.3, 0.2, false);
        p.controller.enableSnapToGround(0.25);
        p.verticalVelocity = Math.min(0, this.vy);
      }
      this.active = false;
      return false;
    }
    if (!this.active) p.stopMovement();
    this.active = true;
    p.standUp();
    p.grounded = false;
    p.verticalVelocity = 0;
    p.controller.disableAutostep();
    p.controller.disableSnapToGround();
    p.previousPosition.copy(p.position);
    if (this.paused) {
      p.body.setNextKinematicTranslation(pos);
      return true;
    }
    const c = this.config,
      len = Math.hypot(input.x, input.z),
      sprint =
        input.sprint &&
        len > 0 &&
        p.stats.canSprint &&
        p.stats.stamina >= c.sprintDrain * dt;
    p.sprinting = sprint;
    const speed =
      (sprint ? c.sprintSpeed : this.submerged ? c.diveSpeed : c.speed) *
      p.combatSpeedMultiplier *
      p.stats.movementMultiplier;
    const x = input.x / Math.max(1, len),
      z = input.z / Math.max(1, len),
      forward = this.submerged ? Math.cos(pitch) : 1;
    const tx = (x * Math.cos(yaw) + z * Math.sin(yaw) * forward) * speed,
      tz = (-x * Math.sin(yaw) + z * Math.cos(yaw) * forward) * speed;
    const blend = 1 - Math.exp(-dt * c.currentResponse);
    this.flowX += (s.flowVelocity.x - this.flowX) * blend;
    this.flowZ += (s.flowVelocity.z - this.flowZ) * blend;
    const vertical = input.dive
      ? -c.verticalSpeed
      : input.ascend
        ? c.verticalSpeed
        : this.submerged && len > 0
          ? -z * Math.sin(pitch) * speed
          : Math.max(
              -1.2,
              Math.min(
                1.2,
                (s.surfaceHeight + 0.16 - (feet + p.height - 0.18)) * 3,
              ),
            );
    this.vy += (vertical - this.vy) * (1 - Math.exp(-dt * 5));
    this.move.x = (tx + this.flowX) * dt;
    this.move.z = (tz + this.flowZ) * dt;
    this.move.y = this.vy * dt;
    if (!p.canMoveAt(pos.x + this.move.x, pos.z + this.move.z)) {
      this.move.x = this.move.z = 0;
    }
    if (!p.canMoveAt(pos.x, pos.z)) return true;
    p.controller.computeColliderMovement(
      p.collider,
      this.move,
      undefined,
      PLAYER_QUERY,
    );
    const corrected = p.controller.computedMovement(this.move);
    this.next.x = pos.x + corrected.x;
    this.next.y = pos.y + corrected.y;
    this.next.z = pos.z + corrected.z;
    p.body.setNextKinematicTranslation(this.next);
    p.horizontalSpeed = Math.hypot(corrected.x, corrected.z) / dt;
    const upstream = len
      ? Math.max(0, -(tx * this.flowX + tz * this.flowZ) / Math.max(0.1, speed))
      : 0;
    if (upstream > 0.01)
      p.stats.spend(Math.min(p.stats.stamina, upstream * 1.5 * dt));
    if (sprint && !p.stats.spend(c.sprintDrain * dt)) p.sprinting = false;
    p.stats.step(dt, false);
    profiler.setCounter("water.swimmingMs", performance.now() - start);
    return true;
  }
}
