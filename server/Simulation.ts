import { VehicleController } from "../src/vehicles/VehicleController";
import { PhysicsWorld } from "../src/physics/PhysicsWorld";
import { PlayerController } from "../src/player/PlayerController";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { WaterVolumeSystem } from "../src/water/WaterVolumeSystem";
import { TerrainStreaming } from "./TerrainStreaming";
import {
  idleMove,
  type MoveInput,
  type SelfState,
} from "../src/network/Protocol";
import type { ServerConfig } from "./Config";
import type { Snapshot } from "./Database";
import { AuthorityDomain } from "./AuthorityDomain";
import type { PlayerGameplay } from "../src/network/GameplayState";
export interface ServerPlayer {
  id: string;
  name: string;
  controller: PlayerController;
  input: MoveInput;
  queue: MoveInput[];
  seq: number;
  lastReceived: number;
  teleport: number;
}
export class Simulation {
  readonly players = new Map<string, ServerPlayer>();
  readonly saved = new Map<string, unknown>();
  readonly generator: TerrainGenerator;
  readonly water: WaterVolumeSystem;
  readonly terrain: TerrainStreaming;
  readonly domain: AuthorityDomain;
  readonly vehicles: VehicleController;
  readonly spawn: { x: number; z: number };
  tick = 0;
  elapsed = 0;
  physicsMs = 0;
  movementMs = 0;
  private constructor(
    readonly config: ServerConfig,
    readonly physics: PhysicsWorld,
  ) {
    this.generator = new TerrainGenerator(config.world);
    this.water = new WaterVolumeSystem(() => this.generator);
    this.terrain = new TerrainStreaming(
      physics,
      config.world,
      (id) => this.domain?.mutations.get(id)?.removed === true,
    );
    this.domain = new AuthorityDomain(this);
    this.vehicles = new VehicleController(this.domain.vehicles, physics, this.water, () => this.generator, (x,z) => this.terrain.collision.hasSupport(x,z));
    let spawn = { x: 8, z: 8 };
    search: for (let ring = 0; ring < 100; ring++)
      for (let i = 0; i < Math.max(1, ring * 8); i++) {
        const a = (i / Math.max(1, ring * 8)) * Math.PI * 2,
          x = Math.cos(a) * ring * 16 + 8,
          z = Math.sin(a) * ring * 16 + 8;
        const s = this.generator.surface(x, z);
        if (
          s.slope < 0.35 &&
          !this.water.query(x, s.height + 0.1, z).isInside
        ) {
          spawn = { x, z };
          break search;
        }
      }
    this.spawn = spawn;
  }
  static async create(
    config: ServerConfig,
    snapshot: Snapshot | null,
  ): Promise<Simulation> {
    const sim = new Simulation(config, await PhysicsWorld.create());
    if (snapshot) {
      if (snapshot.version !== 1)
        throw new Error("Unsupported server snapshot");
      for (const [id, data] of Object.entries(snapshot.players))
        sim.saved.set(id, data);
      sim.elapsed = (snapshot.world as { elapsed?: number })?.elapsed ?? 0;
      sim.domain.restoreWorld(snapshot.world);
    }
    return sim;
  }
  async join(id: string, name: string): Promise<ServerPlayer> {
    if (this.players.has(id))
      throw new Error("This identity is already connected");
    const raw = this.saved.get(id) as
      | { x?: number; y?: number; z?: number; gameplay?: PlayerGameplay }
      | undefined;
    const at =
      raw &&
      [raw.x, raw.y, raw.z].every(
        (v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e6,
      )
        ? { x: raw.x!, z: raw.z! }
        : this.spawn;
    // Include pending join reservations so concurrent joins cannot evict support.
    const gameplay = this.domain.attach(id, raw?.gameplay);
    const p: ServerPlayer = {
      id,
      name,
      controller: new PlayerController(
        this.physics,
        this.terrain.collision,
        undefined,
        gameplay.survival.stats,
      ),
      input: idleMove(),
      queue: [],
      seq: 0,
      lastReceived: 0,
      teleport: 1,
    };
    p.controller.position.set(at.x, raw?.y ?? 1000, at.z);
    p.controller.swimming.water = this.water;
    this.players.set(id, p);
    try {
      await this.terrain.update(
        [...this.players.values()].map((p) => p.controller.position),
      );
      this.physics.world.step();
      const ground = this.physics.ground(at.x, at.z, 10000);
      if (!ground) throw new Error("Spawn terrain not ready");
      const floor = 10000 - ground.timeOfImpact;
      const footY =
        raw?.y !== undefined && raw.y > floor + 0.8 && raw.y < floor + 12
          ? raw.y - 0.9
          : floor + 0.08;
      p.controller.teleport(at.x, footY, at.z);
      if (gameplay.survival.dead) p.controller.setEnabled(false);
      p.controller.ladder.isValid = (id) =>
        this.domain.buildings.isSupported(id) &&
        this.domain.buildingPhysics.active.has(id);
      p.controller.ladder.nearby = () =>
        this.domain.buildingPhysics.nearbyLadders(
          p.controller.position.x,
          p.controller.position.z,
        );
      p.controller.ladder.isTargetCollider = (id, handle) =>
        this.domain.buildingPhysics.colliderOwners.get(handle) === id;
      this.domain.reconcileBuildings();
      return p;
    } catch (e) {
      this.players.delete(id);
      this.domain.players.delete(id);
      p.controller.dispose();
      throw e;
    }
  }
  input(id: string, input: MoveInput): void {
    const p = this.players.get(id);
    if (
      !p ||
      input.seq <= p.lastReceived ||
      p.queue.length >= 12 ||
      input.seq - p.lastReceived > 120
    )
      return;
    p.lastReceived = input.seq;
    p.queue.push(input);
  }
  step(): void {
    const dt = 1 / this.config.TICK_RATE,
      start = performance.now();
    this.tick++;
    this.elapsed += dt;
    // One input per server tick: flooding never grants extra movement time.
    const inputs = new Map<ServerPlayer, MoveInput>();
    for (const p of this.players.values()) {
      const next = p.queue.shift();
      if (next) {
        p.input = next;
        p.seq = next.seq;
      } else {
        p.input = {
          ...idleMove(),
          seq: p.seq,
          yaw: p.input.yaw,
          pitch: p.input.pitch,
        };
      }
      inputs.set(p, p.input);
    }
    const vehicleActors = new Map([...this.players].map(([id,p]) => [id, { player: p.controller, input: p.input }]));
    this.physics.world.timestep = dt / 2;
    this.movementMs = 0;
    this.physicsMs = 0;
    for (let sub = 0; sub < 2; sub++) {
      const movementStart = performance.now();
      this.vehicles.step(dt / 2, vehicleActors);
      for (const [p, input] of inputs)
        p.controller.step(
          dt / 2,
          sub ? { ...input, jump: false } : input,
          input.yaw,
          input.pitch,
        );
      this.movementMs += performance.now() - movementStart;
      const physicsStart = performance.now();
      this.physics.world.step();
      this.physicsMs += performance.now() - physicsStart;
      for (const p of this.players.values()) {
        const c = p.controller,
          x = c.position.x,
          z = c.position.z;
        c.afterStep();
        const player = this.domain.players.get(p.id);
        const input = inputs.get(p)!;
        if (
          player &&
          !player.survival.dead &&
          (input.x || input.z || input.ascend || input.dive) &&
          (c.grounded || c.swimming.active)
        )
          player.progression.travel(
            Math.hypot(c.position.x - x, c.position.z - z),
            c.swimming.active,
            c.sprinting,
            dt / 2,
            this.elapsed + (sub * dt) / 2,
          );
      }
    }
    this.domain.step(dt);
  }
  self(p: ServerPlayer): SelfState {
    const c = p.controller;
    return {
      x: c.position.x,
      y: c.position.y,
      z: c.position.z,
      yaw: p.input.yaw,
      pitch: p.input.pitch,
      seq: p.seq,
      tick: this.tick,
      state: c.state,
      health: c.stats.health,
      attributes: this.domain.players.get(p.id)?.attributes,
      stamina: c.stats.stamina,
      equipment:
        this.domain.players
          .get(p.id)
          ?.inventory.get(30 + this.domain.players.get(p.id)!.selectedSlot)
          ?.itemId ?? "hands",
      name: p.name,
      teleport: p.teleport,
      ...c.movementSnapshot(),
      vehicle: c.mounted,
    };
  }
  leave(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    if (p.controller.mounted) this.vehicles.exit(id, true);
    this.saved.set(id, {
      ...this.self(p),
      gameplay: this.domain.snapshotPlayer(id),
    });
    this.domain.players.delete(id);
    this.domain.combat.removePlayer(id);
    this.players.delete(id);
    p.controller.dispose();
  }
  snapshot(): Snapshot {
    return {
      version: 1,
      world: this.domain.snapshotWorld(),
      players: Object.fromEntries([
        ...this.saved,
        ...[...this.players].map(
          ([id, p]) =>
            [
              id,
              { ...this.self(p), gameplay: this.domain.snapshotPlayer(id) },
            ] as const,
        ),
      ]),
    };
  }
  async dispose(): Promise<void> {
    for (const id of this.players.keys()) this.leave(id);
    this.vehicles.dispose();
    this.domain.buildingPhysics.clear();
    this.domain.animals.dispose();
    await this.terrain.dispose();
    this.physics.dispose();
  }
}
