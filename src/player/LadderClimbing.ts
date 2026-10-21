import RAPIER from "@dimforge/rapier3d-compat";
import { rotatePoint, worldPoint } from "../building/BuildingSnapping";
import type { ClimbDefinition, Vec3 } from "../building/BuildingRegistry";
import { PLAYER_QUERY } from "../physics/PhysicsWorld";
import type { MovementInput, PlayerController } from "./PlayerController";
import { profiler } from "../profiling/PerformanceProfiler";

export interface LadderTarget {
  id: string;
  origin: Vec3;
  yaw: number;
  definition: ClimbDefinition;
}
/** Uses the player's existing capsule/KCC for every movement, including landing transfers. */
export class LadderClimbing {
  target: LadderTarget | null = null;
  hint = "";
  paused = false;
  isValid: (id: string) => boolean = () => true;
  private phase: "align" | "climb" | "top" | "bottom" = "align";
  get movementPhase(): "align" | "climb" | "top" | "bottom" { return this.phase; }
  /** Restore server climbing state without replaying the interaction/range gate. */
  restore(target: LadderTarget | null, phase: "align" | "climb" | "top" | "bottom" = "align"): void {
    if (!target && this.target) this.release();
    this.target = target;
    this.phase = phase;
  }
  private delta = { x: 0, y: 0, z: 0 };
  private next = { x: 0, y: 0, z: 0 };
  constructor(private player: PlayerController) {}
  get active(): boolean {
    return this.target !== null;
  }
  begin(target: LadderTarget): boolean {
    const p = this.player,
      c = target.definition,
      t = p.body.translation(),
      v = rotatePoint(
        [
          t.x - target.origin[0],
          t.y - p.height / 2 - target.origin[1],
          t.z - target.origin[2],
        ],
        -target.yaw,
      );
    const atTop = v[1] >= c.offset[1] + c.height - 0.4;
    if (
      !p.enabled ||
      p.crouching ||
      p.stats.stamina <= 0 ||
      Math.abs(v[0] - c.offset[0]) > c.width / 2 + p.config.radius + 0.25 ||
      Math.abs(v[2] - c.offset[2]) > c.reach ||
      (!atTop && v[2] - c.offset[2] > 0.4) ||
      v[1] < c.offset[1] - 0.4 ||
      v[1] > c.offset[1] + c.height + 0.4 ||
      !this.isValid(target.id)
    )
      return false;
    p.stopMovement();
    p.verticalVelocity = 0;
    p.grounded = false;
    this.target = target;
    this.phase = "align";
    this.hint = "W up · S down · Space release";
    return true;
  }
  release(jump = false): void {
    profiler.setCounter("buildings.climbingMs", 0);
    const t = this.target,
      p = this.player;
    this.target = null;
    this.hint = "";
    p.controller.enableAutostep(0.3, 0.2, false);
    p.controller.enableSnapToGround(0.25);
    p.stopMovement();
    p.grounded = false;
    p.verticalVelocity = jump && p.stats.jump() ? 2.5 : 0;
    if (jump && t) {
      const away = rotatePoint([0, 0, -1], t.yaw);
      p.startDodge(away[0], away[2], 2, 0.18);
    }
  }
  private safeLanding(point: Vec3): boolean {
    const p = this.player,
      w = p.physics.world;
    const pos = { x: point[0], y: point[1] + p.height / 2 + 0.04, z: point[2] };
    if (
      w.intersectionWithShape(
        pos,
        { x: 0, y: 0, z: 0, w: 1 },
        p.collider.shape,
        undefined,
        PLAYER_QUERY,
        p.collider,
        p.body,
      )
    )
      return false;
    for (const [x, z] of [
      [0, 0],
      [-p.config.radius * 0.9, 0],
      [p.config.radius * 0.9, 0],
      [0, -p.config.radius * 0.9],
      [0, p.config.radius * 0.9],
    ]) {
      const hit = w.castRayAndGetNormal(
        new RAPIER.Ray(
          { x: point[0] + x, y: point[1] + 0.22, z: point[2] + z },
          { x: 0, y: -1, z: 0 },
        ),
        0.5,
        true,
        undefined,
        PLAYER_QUERY,
        p.collider,
        p.body,
      );
      if (!hit || hit.normal.y < 0.7) return false;
    }
    return true;
  }
  step(dt: number, input: MovementInput): boolean {
    const t = this.target,
      p = this.player;
    if (!t) return false;
    if (!this.isValid(t.id)) {
      this.release();
      return false;
    }
    if (this.paused) {
      p.previousPosition.copy(p.position);
      p.body.setNextKinematicTranslation(p.body.translation());
      profiler.setCounter("buildings.climbingMs", 0);
      return true;
    }
    if (input.jump) {
      this.release(true);
      return false;
    }
    const start = performance.now(),
      c = t.definition,
      pos = p.body.translation(),
      feet = pos.y - p.height / 2,
      axis = worldPoint(c.offset, t.origin, t.yaw),
      direction = -Math.sign(input.z);
    p.sprinting = false;
    p.verticalVelocity = 0;
    p.grounded = false;
    p.horizontalSpeed = 0;
    p.previousPosition.copy(p.position);
    p.controller.disableSnapToGround();
    p.controller.disableAutostep();
    this.delta.x = 0;
    this.delta.y = 0;
    this.delta.z = 0;
    if (
      (this.phase === "top" && direction < 0) ||
      (this.phase === "bottom" && direction > 0)
    )
      this.phase = "align";
    let goal: Vec3 = [axis[0], feet, axis[2]];
    if (this.phase === "top" || this.phase === "bottom") {
      const landing = worldPoint(
        this.phase === "top" ? c.topExit : c.bottomExit,
        t.origin,
        t.yaw,
      );
      if (!this.safeLanding(landing)) {
        this.hint = "No clear landing. Reverse direction or Space to release.";
        p.stats.step(dt, false);
        return true;
      }
      goal = landing;
      goal[1] = feet;
      if (Math.hypot(goal[0] - pos.x, goal[2] - pos.z) < 0.045) {
        this.release();
        p.verticalVelocity = -1;
        return true;
      }
    }
    const dx = goal[0] - pos.x,
      dz = goal[2] - pos.z,
      distance = Math.hypot(dx, dz),
      max = c.speed * dt;
    if (distance > 0.02) {
      const scale = Math.min(1, max / distance);
      this.delta.x = dx * scale;
      this.delta.z = dz * scale;
    } else if (this.phase === "align") this.phase = "climb";
    if (this.phase === "climb" && distance <= 0.03) {
      if (direction > 0 && feet >= axis[1] + c.height + 0.025 - 1e-4)
        this.phase = "top";
      else if (direction < 0 && feet <= axis[1] + 0.025 + 1e-4)
        this.phase = "bottom";
      else
        this.delta.y =
          direction > 0
            ? Math.min(max, axis[1] + c.height + 0.025 - feet)
            : direction < 0
              ? -Math.min(max, Math.max(0, feet - axis[1] - 0.025))
              : 0;
    }
    p.controller.computeColliderMovement(
      p.collider,
      this.delta,
      undefined,
      PLAYER_QUERY,
    );
    const movement = p.controller.computedMovement();
    if (Math.abs(movement.y) > 0.001 && !p.stats.spend(c.stamina * dt)) {
      this.release();
      return false;
    }
    this.next.x = pos.x + movement.x;
    this.next.y = pos.y + movement.y;
    this.next.z = pos.z + movement.z;
    p.body.setNextKinematicTranslation(this.next);
    p.horizontalSpeed = Math.hypot(movement.x, movement.z) / dt;
    this.hint =
      Math.abs(this.delta.y) > 0.001 && Math.abs(movement.y) < 0.001
        ? "Blocked by a floor or hatch. Open it or reverse direction."
        : "W up · S down · Space release";
    p.stats.step(dt, false);
    profiler.setCounter("buildings.climbingMs", performance.now() - start);
    return true;
  }
}
