import type { PlayerController } from "../player/PlayerController";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import { MAX_PENDING_INPUTS, type MoveInput, type SelfState } from "./Protocol";
export class ClientPrediction {
  readonly pending: MoveInput[] = [];
  error = 0;
  reconciliations = 0;
  readonly offset = { x: 0, y: 0, z: 0 };
  restoreClimbing: (state: SelfState) => void = () => {};
  constructor(
    private player: PlayerController,
    private physics: PhysicsWorld,
    readonly tickRate: number,
  ) {}
  private replay(input: MoveInput): void {
    const dt = 1 / this.tickRate / 2;
    this.physics.world.timestep = dt;
    for (let i = 0; i < 2; i++) {
      this.player.step(
        dt,
        i ? { ...input, jump: false } : input,
        input.yaw,
        input.pitch,
      );
      this.physics.world.step();
      this.player.afterStep();
    }
  }
  predict(input: MoveInput): boolean {
    if (this.pending.length >= MAX_PENDING_INPUTS) return false;
    this.pending.push(input);
    this.replay(input);
    return true;
  }
  reconcile(state: SelfState): void {
    const before = this.player.position.clone();
    while (this.pending.length && this.pending[0].seq <= state.seq)
      this.pending.shift();
    this.player.restoreMovement(state);
    this.player.stats.health = state.health;
    this.player.stats.stamina = state.stamina;
    this.restoreClimbing(state);
    for (const input of this.pending) this.replay(input);
    this.error = before.distanceTo(this.player.position);
    if (this.error < 3) {
      this.offset.x += before.x - this.player.position.x;
      this.offset.y += before.y - this.player.position.y;
      this.offset.z += before.z - this.player.position.z;
    } else this.offset.x = this.offset.y = this.offset.z = 0;
    if (this.error > 0.05) this.reconciliations++;
  }
  reset(): void {
    this.pending.length = 0;
  }
  smooth(dt: number): void {
    const blend = Math.exp(-12 * dt);
    this.offset.x *= blend;
    this.offset.y *= blend;
    this.offset.z *= blend;
  }
}
