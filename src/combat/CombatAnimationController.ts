import type { CombatAnimation } from "./CombatTypes";
import type { WeaponDefinition } from "./WeaponRegistry";
export class CombatAnimationController {
  readonly state: CombatAnimation = {
    phase: "idle",
    progress: 0,
    draw: 0,
    blocking: false,
    hit: 0,
    style: "swing",
  };
  melee(weapon: WeaponDefinition, elapsed: number): void {
    this.state.style = weapon.animation;
    if (elapsed < weapon.windup) {
      this.state.phase = "windup";
      this.state.progress = elapsed / weapon.windup;
    } else if (elapsed < weapon.windup + weapon.active) {
      this.state.phase = "active";
      this.state.progress = (elapsed - weapon.windup) / weapon.active;
    } else {
      this.state.phase = "recovery";
      this.state.progress = Math.min(
        1,
        (elapsed - weapon.windup - weapon.active) / weapon.recovery,
      );
    }
  }
  idle(): void {
    this.state.phase = "idle";
    this.state.progress = 0;
    this.state.draw = 0;
  }
  step(dt: number): void {
    this.state.hit = Math.max(0, this.state.hit - dt);
  }
}
