import type { PlayerController } from "../player/PlayerController";
import { applyAttributes } from "../progression/CharacterAttributes";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import { MAX_PENDING_INPUTS, type MoveInput, type SelfState } from "./Protocol";
import RAPIER from "@dimforge/rapier3d-compat";
import { PLAYER_QUERY } from "../physics/PhysicsWorld";
export class ClientPrediction {
  readonly pending: MoveInput[] = [];
  error = 0;
  reconciliations = 0;
  replayed = 0;
  private lastTick = -1;
  private teleport: number | undefined;
  private predicted = new Map<
    number,
    {
      x: number;
      y: number;
      z: number;
      grounded: boolean;
      crouching: boolean;
      ladderId: string | null;
      ladderCooldown: number;
      swimming: boolean;
    }
  >();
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
    const p = this.player;
    this.predicted.set(input.seq, {
      x: p.position.x,
      y: p.position.y,
      z: p.position.z,
      grounded: p.grounded,
      crouching: p.crouching,
      ladderId: p.ladder.target?.id ?? null,
      ladderCooldown: p.ladder.reattachDelay,
      swimming: p.swimming.active,
    });
    return true;
  }
  reconcile(state: SelfState): void {
    if (state.attributes) applyAttributes(this.player.stats, state.attributes);
    if (state.tick <= this.lastTick) return;
    this.lastTick = state.tick;
    const hard =
      this.teleport !== undefined && this.teleport !== state.teleport;
    this.teleport = state.teleport;
    const mountedChanged = (this.player.mounted?.id ?? null) !== (state.vehicle?.id ?? null);
    if (state.vehicle || mountedChanged) {
      const before = this.player.position.clone();
      this.pending.splice(0, this.pending.findIndex(i => i.seq > state.seq) < 0 ? this.pending.length : this.pending.findIndex(i => i.seq > state.seq));
      this.predicted.clear();
      this.player.mounted = state.vehicle ?? null;
      this.player.setEnabled(!state.vehicle && state.health > 0);
      this.player.restoreMovement(state);
      this.player.stats.health = state.health; this.player.stats.stamina = state.stamina;
      if (state.vehicle && !hard && before.distanceTo(state) < 3) { this.offset.x += before.x - state.x; this.offset.y += before.y - state.y; this.offset.z += before.z - state.z; }
      else this.offset.x = this.offset.y = this.offset.z = 0;
      return;
    }
    const ack = this.predicted.get(state.seq);
    if (hard) {
      this.pending.length = 0;
      this.predicted.clear();
    }
    const before = this.player.position.clone();
    while (this.pending.length && this.pending[0].seq <= state.seq)
      this.pending.shift();
    for (const seq of this.predicted.keys())
      if (seq <= state.seq) this.predicted.delete(seq);
    this.error = ack
      ? Math.hypot(ack.x - state.x, ack.y - state.y, ack.z - state.z)
      : before.distanceTo(state);
    this.player.stats.health = state.health;
    // Agreed acknowledgements need no replay. Mode changes still reconcile.
    if (
      !hard &&
      ack &&
      this.error < 0.025 &&
      ack.grounded === state.grounded &&
      ack.crouching === state.crouching &&
      ack.ladderId === state.ladderId &&
      Math.abs(ack.ladderCooldown - (state.ladderCooldown ?? 0)) < 0.035 &&
      ack.swimming === state.swimming.active
    )
      return;
    this.player.restoreMovement(state);
    this.player.stats.health = state.health;
    this.player.stats.stamina = state.stamina;
    this.restoreClimbing(state);
    for (const input of this.pending) {
      this.replay(input);
      this.replayed++;
      const p = this.player;
      this.predicted.set(input.seq, {
        x: p.position.x,
        y: p.position.y,
        z: p.position.z,
        grounded: p.grounded,
        crouching: p.crouching,
        ladderId: p.ladder.target?.id ?? null,
        ladderCooldown: p.ladder.reattachDelay,
        swimming: p.swimming.active,
      });
    }
    const correction = before.distanceTo(this.player.position);
    const direction = before.clone().sub(this.player.position);
    const blocked =
      correction > 0.001 &&
      !!this.physics.world.castRay(
        new RAPIER.Ray(this.player.position, direction.normalize()),
        correction,
        true,
        undefined,
        PLAYER_QUERY,
        this.player.collider,
        this.player.body,
      );
    if (!hard && !blocked && correction < 0.65) {
      this.offset.x += before.x - this.player.position.x;
      this.offset.y += before.y - this.player.position.y;
      this.offset.z += before.z - this.player.position.z;
      const length = Math.hypot(this.offset.x, this.offset.y, this.offset.z);
      if (length > 0.5) {
        this.offset.x *= 0.5 / length;
        this.offset.y *= 0.5 / length;
        this.offset.z *= 0.5 / length;
      }
    } else this.offset.x = this.offset.y = this.offset.z = 0;
    if (this.error > 0.05) this.reconciliations++;
  }
  reset(): void {
    this.pending.length = 0;
    this.predicted.clear();
    this.lastTick = -1;
    this.teleport = undefined;
    this.offset.x = this.offset.y = this.offset.z = 0;
  }
  smooth(dt: number): void {
    const blend = Math.exp(-12 * dt);
    this.offset.x *= blend;
    this.offset.y *= blend;
    this.offset.z *= blend;
  }
}
