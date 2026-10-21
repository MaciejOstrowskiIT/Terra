import {
  Room,
  ServerError,
  type Client,
  type AuthContext,
} from "@colyseus/core";
import { StateView } from "@colyseus/schema";
import {
  NetworkPlayer,
  NetworkWorld,
  NetworkAnimal,
  NetworkProjectile,
} from "../src/network/State";
import {
  joinSchema,
  moveSchema,
  actionSchema,
  type GameCommand,
} from "../src/network/Protocol";
import type { ServerConfig } from "./Config";
import type { Database } from "./Database";
import { Simulation } from "./Simulation";
export interface RoomDependencies {
  config: ServerConfig;
  database: Database;
  content: string;
}
export class GameRoom extends Room<{ state: NetworkWorld }> {
  state = new NetworkWorld();
  simulation!: Simulation;
  private deps!: RoomDependencies;
  private identities = new Map<string, string>();
  private reservations = new Set<string>();
  private views = new Map<string, Set<string>>();
  private animalViews = new Map<string, Set<string>>();
  private projectileViews = new Map<string, Set<string>>();
  private accumulator = 0;
  private snapshotAt = 0;
  private patchAt = 0;
  private saving: Promise<void> = Promise.resolve();
  private actions: { client: Client; seq: number; command: GameCommand }[] = [];
  private busy = false;
  faulted = false;
  private gameplayAt = 0;
  metrics = {
    tickMs: 0,
    overruns: 0,
    physicsMs: 0,
    aiMs: 0,
    actionMs: 0,
    messagesIn: 0,
    messagesOut: 0,
  };
  async onCreate(deps: RoomDependencies): Promise<void> {
    this.deps = deps;
    this.autoDispose = false;
    this.maxClients = deps.config.MAX_PLAYERS;
    this.maxMessagesPerSecond = 80;
    this.patchRate = 1000 / deps.config.PATCH_RATE;
    const saved = await deps.database.load(
      deps.config.WORLD_ID,
      this.metadataRecord(),
    );
    this.simulation = await Simulation.create(deps.config, saved);
    this.onMessage("input", (client, raw: unknown) => {
      this.metrics.messagesIn++;
      const parsed = moveSchema.safeParse(raw);
      if (!parsed.success) {
        client.leave(4002, "Invalid movement input");
        return;
      }
      const id = this.identities.get(client.sessionId);
      if (id) this.simulation.input(id, parsed.data);
    });
    this.onMessage("ping", (client, nonce: unknown) => {
      if (typeof nonce === "number" && Number.isFinite(nonce))
        client.send("pong", nonce);
    });
    this.onMessage("action", (client, raw: unknown) => {
      this.metrics.messagesIn++;
      const parsed = actionSchema.safeParse(raw);
      if (!parsed.success) {
        client.leave(4002, "Malformed gameplay command");
        return;
      }
      if (
        this.faulted ||
        this.actions.length >= 32 ||
        this.actions.filter((a) => a.client === client).length >= 8
      ) {
        client.send("actionResult", {
          seq: parsed.data.seq,
          ok: false,
          error: "Server busy; wait for confirmation",
        });
        return;
      }
      this.actions.push({ client, ...parsed.data });
      void this.drainActions();
    });
    this.onMessage("*", (client) => {
      client.leave(4002, "Unknown command");
    });
    this.setSimulationInterval((delta) => {
      const start = performance.now(),
        dt = 1000 / deps.config.TICK_RATE;
      if (this.faulted) return;
      this.accumulator = Math.min(250, this.accumulator + Math.min(250, delta));
      if (this.busy) return;
      let steps = 0;
      while (this.accumulator >= dt && steps++ < 4) {
        const revision = this.simulation.domain.economyRevision;
        this.simulation.step();
        this.accumulator -= dt;
        if (revision !== this.simulation.domain.economyRevision) {
          this.busy = true;
          void this.save()
            .then(() => {
              this.publish(true);
            })
            .catch(() => this.storageFailure())
            .finally(() => {
              this.busy = false;
              void this.drainActions();
            });
          break;
        }
      }
      if (!this.busy && this.accumulator >= dt) {
        this.metrics.overruns++;
        this.accumulator %= dt;
      }
      this.state.tick = this.simulation.tick;
      this.state.elapsed = this.simulation.elapsed;
      this.state.weatherTime = this.simulation.elapsed;
      if (!this.busy && performance.now() - this.patchAt >= this.patchRate!) {
        this.patchAt = performance.now();
        this.publish();
      }
      if (performance.now() - this.snapshotAt > 15000) {
        this.snapshotAt = performance.now();
        void this.save().catch((e) =>
          console.error(
            "Periodic snapshot failed",
            e instanceof Error ? e.message : "database error",
          ),
        );
      }
      this.metrics.tickMs = performance.now() - start;
      this.metrics.physicsMs = this.simulation.physicsMs;
      this.metrics.aiMs = this.simulation.domain.animals.aiMs;
    }, 1000 / deps.config.TICK_RATE);
  }
  private metadataRecord() {
    return {
      version: 1,
      config: this.deps.config.world,
      content: this.deps.content,
    };
  }
  async onAuth(
    _client: Client,
    raw: unknown,
    context: AuthContext,
  ): Promise<string> {
    if (
      context.headers.get("origin") &&
      !this.deps.config.origins.includes(context.headers.get("origin")!)
    )
      throw new ServerError(403, "Origin not allowed");
    const join = joinSchema.safeParse(raw);
    if (!join.success)
      throw new ServerError(
        400,
        "Protocol/revision or session request mismatch",
      );
    if (join.data.content !== this.deps.content)
      throw new ServerError(409, "Gameplay content/mod manifest mismatch");
    const id = await this.deps.database.authenticate(join.data.token);
    if (!id)
      throw new ServerError(401, "Invalid server-issued guest credential");
    if (this.reservations.has(id) || this.simulation.players.has(id))
      throw new ServerError(409, "Player already connected");
    return id;
  }
  async onJoin(client: Client, raw: unknown, auth: string): Promise<void> {
    const join = joinSchema.parse(raw);
    if (this.reservations.has(auth) || this.simulation.players.has(auth))
      throw new ServerError(409, "Player already connected");
    this.reservations.add(auth);
    while (this.busy && !this.faulted)
      await new Promise((resolve) => setTimeout(resolve, 10));
    if (this.faulted) {
      this.reservations.delete(auth);
      throw new ServerError(503, "Server persistence recovery required");
    }
    this.busy = true;
    let committing = false;
    try {
      const p = await this.simulation.join(auth, join.name);
      this.identities.set(client.sessionId, auth);
      const net = new NetworkPlayer();
      Object.assign(net, this.simulation.self(p));
      this.state.players.set(auth, net);
      client.view = new StateView();
      this.views.set(client.sessionId, new Set());
      this.animalViews.set(client.sessionId, new Set());
      this.projectileViews.set(client.sessionId, new Set());
      committing = true;
      await this.save();
      committing = false;
      this.publish(true);
      client.send("welcome", {
        playerId: auth,
        config: this.deps.config.world,
        tickRate: this.deps.config.TICK_RATE,
        patchRate: this.deps.config.PATCH_RATE,
        content: this.deps.content,
      });
      client.send("self", this.simulation.self(p));
      client.send("gameplay", this.simulation.domain.snapshotPlayer(auth));
      client.send("nearby", this.simulation.domain.nearby(p));
    } catch (error) {
      if (committing) this.storageFailure();
      this.simulation.leave(auth);
      this.state.players.delete(auth);
      this.identities.delete(client.sessionId);
      this.views.delete(client.sessionId);
      this.animalViews.delete(client.sessionId);
      this.projectileViews.delete(client.sessionId);
      client.view?.dispose();
      throw error;
    } finally {
      this.reservations.delete(auth);
      this.busy = false;
      void this.drainActions();
    }
  }
  async onDrop(client: Client): Promise<void> {
    const id = this.identities.get(client.sessionId),
      p = id && this.simulation.players.get(id);
    if (p) {
      p.queue.length = 0;
      p.input = { ...p.input, x: 0, z: 0, jump: false, reel: false };
      p.controller.stopMovement();
      this.simulation.domain.players.get(p.id)?.fishing.cancel();
    }
    await this.allowReconnection(client, 20);
  }
  onReconnect(client: Client): void {
    const id = this.identities.get(client.sessionId),
      p = id && this.simulation.players.get(id);
    if (p) {
      p.queue.length = 0;
      p.lastReceived = p.seq;
      client.send("self", this.simulation.self(p));
    }
  }
  async onLeave(client: Client): Promise<void> {
    const id = this.identities.get(client.sessionId);
    if (id) {
      this.simulation.leave(id);
      this.state.players.delete(id);
    }
    this.identities.delete(client.sessionId);
    this.views.delete(client.sessionId);
    this.animalViews.delete(client.sessionId);
    this.projectileViews.delete(client.sessionId);
    client.view?.dispose();
    if (id && !this.busy && !this.faulted) await this.save();
  }
  private async drainActions(): Promise<void> {
    if (this.busy || this.faulted) return;
    this.busy = true;
    try {
      while (this.actions.length && !this.faulted) {
        const action = this.actions.shift()!,
          id = this.identities.get(action.client.sessionId),
          actor = id && this.simulation.players.get(id);
        if (!actor) continue;
        const player = this.simulation.domain.players.get(actor.id)!;
        if (
          action.seq <= player.actionSeq ||
          action.seq > player.actionSeq + 32
        ) {
          action.client.send("actionResult", {
            seq: action.seq,
            ok: false,
            error: "Duplicate or out-of-order action",
          });
          continue;
        }
        if (action.command.type === "respawn") {
          await this.simulation.terrain.update(
            [...this.simulation.players.values()]
              .map((p) => ({
                x: p.controller.position.x,
                z: p.controller.position.z,
              }))
              .concat(this.simulation.spawn),
          );
          this.simulation.physics.world.step();
          if (this.simulation.players.get(actor.id) !== actor) continue;
        }
        const started = performance.now();
        const result = this.simulation.domain.command(actor, action.command);
        player.actionSeq = action.seq;
        await this.save();
        this.metrics.actionMs = performance.now() - started;
        this.simulation.domain.reconcileBuildings();
        this.publish(true);
        action.client.send("actionResult", { seq: action.seq, ...result });
      }
    } catch (e) {
      console.error(
        "Authoritative transaction failed",
        e instanceof Error ? e.message : "storage error",
      );
      this.storageFailure();
    } finally {
      this.busy = false;
    }
  }
  private storageFailure(): void {
    this.faulted = true;
    this.actions.length = 0;
    // Fail closed: uncertain commits are recovered from PostgreSQL after restart,
    // never overwritten by an automatic save of an in-memory draft.
    for (const client of this.clients)
      client.leave(
        4503,
        "Persistence unavailable; reconnect after server recovery",
      );
  }
  private publish(forceGameplay = false): void {
    if (this.faulted) return;
    const feedback = this.simulation.domain.feedback.splice(0);
    const gameplay =
      forceGameplay || performance.now() - this.gameplayAt > 1000;
    if (gameplay) {
      this.gameplayAt = performance.now();
      this.simulation.domain.reconcileBuildings();
    }
    for (const [id, p] of this.simulation.players) {
      const state = this.state.players.get(id);
      if (state) Object.assign(state, this.simulation.self(p));
    }
    for (const [id, a] of this.simulation.domain.animals.active) {
      let net = this.state.animals.get(id);
      if (!net) {
        net = new NetworkAnimal();
        this.state.animals.set(id, net);
      }
      Object.assign(net, {
        x: a.record.position[0],
        y: a.record.position[1],
        z: a.record.position[2],
        yaw: a.ai.yaw,
        speed: a.ai.speed,
        state: a.ai.state,
        health: a.record.health,
      });
    }
    for (const id of this.state.animals.keys())
      if (!this.simulation.domain.animals.active.has(id))
        this.state.animals.delete(id);
    const projectiles = this.simulation.domain.combat.projectiles,
      liveProjectiles = new Set(projectiles.map((p) => p.id));
    for (const shot of projectiles) {
      let net = this.state.projectiles.get(shot.id);
      if (!net) {
        net = new NetworkProjectile();
        this.state.projectiles.set(shot.id, net);
      }
      Object.assign(net, {
        ...shot.position,
        vx: shot.velocity.x,
        vy: shot.velocity.y,
        vz: shot.velocity.z,
      });
    }
    for (const id of this.state.projectiles.keys())
      if (!liveProjectiles.has(id)) this.state.projectiles.delete(id);
    for (const client of this.clients) {
      const id = this.identities.get(client.sessionId),
        p = id && this.simulation.players.get(id),
        seen = this.views.get(client.sessionId);
      if (!p || !seen || !client.view) continue;
      for (const [otherId, other] of this.simulation.players) {
        const net = this.state.players.get(otherId);
        if (!net) continue;
        const distance = p.controller.position.distanceTo(
          other.controller.position,
        );
        const visible = distance < (seen.has(otherId) ? 448 : 384);
        if (visible && !seen.has(otherId)) {
          client.view.add(net);
          seen.add(otherId);
        }
        if (!visible && seen.delete(otherId)) client.view.remove(net);
      }
      for (const absent of seen)
        if (!this.state.players.has(absent)) seen.delete(absent);
      const animalSeen = this.animalViews.get(client.sessionId)!;
      for (const [animalId, net] of this.state.animals) {
        const near =
          Math.hypot(
            net.x - p.controller.position.x,
            net.z - p.controller.position.z,
          ) < (animalSeen.has(animalId) ? 256 : 224);
        if (near && !animalSeen.has(animalId)) {
          client.view.add(net);
          animalSeen.add(animalId);
        } else if (!near && animalSeen.delete(animalId))
          client.view.remove(net);
      }
      for (const id of animalSeen)
        if (!this.state.animals.has(id)) animalSeen.delete(id);
      const projectileSeen = this.projectileViews.get(client.sessionId)!;
      for (const [id, net] of this.state.projectiles) {
        const near =
          Math.hypot(
            net.x - p.controller.position.x,
            net.z - p.controller.position.z,
          ) < (projectileSeen.has(id) ? 256 : 224);
        if (near && !projectileSeen.has(id)) {
          client.view.add(net);
          projectileSeen.add(id);
        } else if (!near && projectileSeen.delete(id)) client.view.remove(net);
      }
      for (const id of projectileSeen)
        if (!this.state.projectiles.has(id)) projectileSeen.delete(id);
      client.send("self", this.simulation.self(p));
      client.send("serverMetrics", {
        tickMs: this.metrics.tickMs,
        overruns: this.metrics.overruns,
      });
      if (this.simulation.domain.players.get(p.id)?.fishing.phase !== "idle")
        client.send("fishing", this.simulation.domain.fishingState(p.id));
      if (gameplay) {
        client.send("gameplay", this.simulation.domain.snapshotPlayer(p.id));
        client.send("nearby", this.simulation.domain.nearby(p));
      }
      for (const event of feedback) {
        const point =
          event.kind === "combat" ? event.result.event.position : event.point;
        if (
          Math.hypot(
            point[0] - p.controller.position.x,
            point[2] - p.controller.position.z,
          ) < 224
        )
          client.send("feedback", event);
      }
      this.metrics.messagesOut += 2;
    }
    // At most 8 overlapping 3x3 collision neighbourhoods, in one worker queue.
    void this.simulation.terrain
      .update(
        [...this.simulation.players.values()].map((p) => p.controller.position),
      )
      .catch((e) =>
        console.error(
          "Terrain stream failed",
          e instanceof Error ? e.message : "worker error",
        ),
      );
  }
  save(): Promise<void> {
    if (this.faulted)
      return Promise.reject(new Error("Persistence fault: restart required"));
    const snapshot = this.simulation.snapshot();
    this.saving = this.saving
      .catch(() => {})
      .then(() =>
        this.deps.database.save(
          this.deps.config.WORLD_ID,
          this.metadataRecord(),
          snapshot,
        ),
      );
    return this.saving;
  }
  async onDispose(): Promise<void> {
    try {
      await this.saving;
      if (!this.faulted) await this.save();
    } finally {
      await this.simulation.dispose();
    }
  }
}
