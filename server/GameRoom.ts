import {
  Room,
  ServerError,
  type Client,
  type AuthContext,
} from "@colyseus/core";
import { type Schema } from "@colyseus/schema";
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
  type ActionResult,
} from "../src/network/Protocol";
import type { WorldContext } from "../src/network/WorldReplication";
import type { ServerConfig } from "./Config";
import { secretMatches } from "./Database";
import type { Database } from "./Database";
import { Simulation, type ServerPlayer } from "./Simulation";
import { InterestGrid } from "./InterestGrid";
import {
  RegionReplication,
  regionSubscription,
  type RegionSubscription,
} from "./RegionReplication";
import { ServerProfiler } from "./ServerProfiler";
import { SharedViews } from "./SharedViews";
export interface RoomDependencies {
  config: ServerConfig;
  database: Database;
  content: string;
  worldContent?: string;
}
export class GameRoom extends Room<{ state: NetworkWorld }> {
  private testAdministrators = new Set<string>();
  private revokeTestTools(client: Client): void {
    this.testAdministrators.delete(client.sessionId);
    const id = this.identities.get(client.sessionId),
      p = id && this.simulation?.domain.players.get(id);
    if (p) p.freeBuild = false;
    this.signatures.get(client.sessionId)?.delete("gameplay");
  }
  state = new NetworkWorld();
  simulation!: Simulation;
  private deps!: RoomDependencies;
  private identities = new Map<string, string>();
  private reservations = new Set<string>();
  private interest = new Map<string, Set<string>>();
  private regions = new Map<string, RegionSubscription>();
  private signatures = new Map<string, Map<string, string>>();
  private limits = new Map<
    string,
    Map<string, { tokens: number; at: number }>
  >();
  private grid = new InterestGrid<Schema>();
  private sharedViews = new SharedViews();
  private replication!: RegionReplication;
  readonly profiler = new ServerProfiler();
  private pendingSteps = 0;
  private lowAt = 0;
  private reconcileAt = 0;
  private metricsAt = 0;
  private terrainBusy = false;
  private saving: Promise<void> = Promise.resolve();
  private actions: { client: Client; seq: number; command: GameCommand }[] = [];
  private busy = false;
  private eventSeq = 0;
  private beforePatchMs = 0;
  faulted = false;
  metrics = {
    tickMs: 0,
    overruns: 0,
    physicsMs: 0,
    aiMs: 0,
    actionMs: 0,
    messagesIn: 0,
    messagesOut: 0,
    replicationMs: 0,
    aoiMs: 0,
    deferredSteps: 0,
    droppedSteps: 0,
    commits: 0,
    duplicateActions: 0,
  };
  async onCreate(deps: RoomDependencies): Promise<void> {
    this.deps = deps;
    this.autoDispose = false;
    this.maxClients = deps.config.MAX_PLAYERS;
    this.maxMessagesPerSecond = 100;
    this.patchRate = 1000 / deps.config.PATCH_RATE;
    const saved = await deps.database.load(
      deps.config.WORLD_ID,
      this.metadataRecord(),
    );
    this.simulation = await Simulation.create(deps.config, saved);
    this.replication = new RegionReplication(
      this.simulation.domain,
      this.roomId,
    );
    this.replication.refresh();
    this.onMessage("input", (client, raw: unknown) => {
      this.metrics.messagesIn++;
      if (!this.allow(client, "input", 65, 90)) return;
      const parsed = moveSchema.safeParse(raw);
      if (!parsed.success) {
        client.leave(4002, "Invalid movement input");
        return;
      }
      const id = this.identities.get(client.sessionId);
      if (id) this.simulation.input(id, parsed.data);
    });
    this.onMessage("ping", (client, nonce: unknown) => {
      if (
        this.allow(client, "ping", 2, 4) &&
        typeof nonce === "number" &&
        Number.isFinite(nonce)
      )
        client.send("pong", nonce);
    });
    this.onMessage("resync", (client) => {
      if (!this.allow(client, "resync", 0.5, 2)) return;
      const sub = this.regions.get(client.sessionId);
      if (sub) sub.initialized = false;
      this.signatures.get(client.sessionId)?.clear();
    });
    this.onMessage("testToolsAuth", (client, raw: unknown) => {
      if (!this.allow(client, "testToolsAuth", 0.2, 3)) {
        client.send("testToolsAuthResult", {
          ok: false,
          error: "Wait before trying the administrator key again",
        });
        return;
      }
      this.revokeTestTools(client);
      const ok =
        !this.faulted &&
        this.deps.config.TEST_TOOLS_ENABLED &&
        !!this.identities.get(client.sessionId) &&
        typeof raw === "string" &&
        raw.length <= 128 &&
        !!this.deps.config.ADMIN_TOKEN &&
        secretMatches(raw, this.deps.config.ADMIN_TOKEN);
      if (ok) this.testAdministrators.add(client.sessionId);
      client.send("testToolsAuthResult", {
        ok,
        ...(!ok
          ? {
              error:
                "Test tools are disabled or the administrator key is invalid",
            }
          : {}),
      });
    });
    this.onMessage("action", (client, raw: unknown) => {
      this.metrics.messagesIn++;
      const parsed = actionSchema.safeParse(raw);
      if (!parsed.success) {
        client.leave(4002, "Malformed gameplay command");
        return;
      }
      if (
        !this.allow(client, "action", 20, 24) ||
        this.faulted ||
        this.actions.length >= 32 ||
        this.actions.filter((a) => a.client === client).length >= 8
      ) {
        client.send("actionResult", {
          seq: parsed.data.seq,
          ok: false,
          error: "Server busy; retry the same operation after confirmation",
        });
        return;
      }
      this.actions.push({ client, ...parsed.data });
      void this.drainActions();
    });
    this.onMessage("*", (client) => client.leave(4002, "Unknown command"));
    // The installed Colyseus API owns wall-clock accumulation and caps catch-up
    // at five steps. A separate bounded backlog retains short durable commits.
    this.setFixedTimestep(
      () => {
        if (this.faulted) return;
        if (this.pendingSteps >= 8) {
          this.metrics.droppedSteps++;
        } else this.pendingSteps++;
        if (this.busy) {
          this.metrics.deferredSteps++;
          return;
        }
        let steps = 0;
        while (this.pendingSteps > 0 && steps++ < 4 && !this.busy) {
          this.pendingSteps--;
          const start = performance.now(),
            revision = this.simulation.domain.economyRevision;
          this.simulation.step();
          this.metrics.tickMs = performance.now() - start;
          this.metrics.physicsMs = this.simulation.physicsMs;
          this.metrics.aiMs = this.simulation.domain.animals.aiMs;
          this.profiler.record("tickMs", this.metrics.tickMs);
          this.profiler.record("physicsMs", this.metrics.physicsMs);
          this.profiler.record("aiMs", this.metrics.aiMs);
          this.profiler.record("playerMovementMs", this.simulation.movementMs);
          if (this.metrics.tickMs > 1000 / deps.config.TICK_RATE)
            this.metrics.overruns++;
          if (revision !== this.simulation.domain.economyRevision) {
            this.busy = true;
            void this.save()
              .then(() => this.publish(true))
              .catch(() => this.storageFailure())
              .finally(() => {
                this.busy = false;
                void this.drainActions();
              });
          }
        }
      },
      deps.config.TICK_RATE,
      { subSteps: 2 },
    );
    this.clock.setInterval(() => {
      if (this.busy || this.faulted) return;
      this.busy = true;
      void this.save()
        .catch(() => this.storageFailure())
        .finally(() => {
          this.busy = false;
          void this.drainActions();
        });
    }, 15000);
  }
  onBeforePatch(): void {
    const start = performance.now();
    if (this.simulation && !this.busy && !this.faulted) this.publish();
    this.beforePatchMs = performance.now() - start;
  }
  override broadcastPatch(): boolean {
    const start = performance.now();
    this.beforePatchMs = 0;
    try {
      const result = super.broadcastPatch();
      this.sharedViews?.commit();
      return result;
    } finally {
      this.profiler?.record(
        "serializationMs",
        Math.max(0, performance.now() - start - this.beforePatchMs),
      );
    }
  }
  private allow(
    client: Client,
    key: string,
    rate: number,
    burst: number,
  ): boolean {
    let buckets = this.limits.get(client.sessionId);
    if (!buckets) {
      buckets = new Map();
      this.limits.set(client.sessionId, buckets);
    }
    const now = performance.now(),
      old = buckets.get(key) ?? { tokens: burst, at: now };
    old.tokens = Math.min(burst, old.tokens + ((now - old.at) * rate) / 1000);
    old.at = now;
    buckets.set(key, old);
    if (old.tokens < 1) return false;
    old.tokens--;
    return true;
  }
  private metadataRecord() {
    return {
      version: 1,
      config: this.deps.config.world,
      content: this.deps.worldContent ?? this.deps.content,
    };
  }
  async onAuth(
    _client: Client,
    raw: unknown,
    context: AuthContext,
  ): Promise<string> {
    const origin = context.headers.get("origin");
    if (origin && !this.deps.config.origins.includes(origin))
      throw new ServerError(403, "Origin not allowed");
    const join = joinSchema.safeParse(raw);
    if (!join.success)
      throw new ServerError(
        400,
        "Protocol/revision mismatch; reload the client",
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
    await this.acquire();
    if (this.faulted) {
      this.reservations.delete(auth);
      this.busy = false;
      throw new ServerError(503, "Server persistence recovery required");
    }
    let committing = false;
    try {
      const p = await this.simulation.join(auth, join.name);
      this.identities.set(client.sessionId, auth);
      const net = new NetworkPlayer();
      Object.assign(net, this.simulation.self(p));
      this.state.players.set(auth, net);
      this.interest.set(client.sessionId, new Set());
      this.regions.set(client.sessionId, regionSubscription());
      this.signatures.set(client.sessionId, new Map());
      this.profiler.attach(client);
      committing = true;
      await this.save();
      committing = false;
      this.publish(true);
      client.send("welcome", {
        testToolsAvailable: this.deps.config.TEST_TOOLS_ENABLED,
        playerId: auth,
        config: this.deps.config.world,
        tickRate: this.deps.config.TICK_RATE,
        patchRate: this.deps.config.PATCH_RATE,
        content: this.deps.content,
        interpolationMs: this.deps.config.INTERPOLATION_MS,
        interestRadius: this.deps.config.AOI_RADIUS,
        interactionRadius: this.deps.config.INTERACTION_RADIUS,
      });
    } catch (error) {
      if (committing) this.storageFailure();
      this.simulation.leave(auth);
      this.state.players.delete(auth);
      this.cleanup(client);
      throw error;
    } finally {
      this.reservations.delete(auth);
      this.busy = false;
      void this.drainActions();
    }
  }
  async onDrop(client: Client, code?: number): Promise<void> {
    this.revokeTestTools(client);
    this.actions = this.actions.filter((a) => a.client !== client);
    const id = this.identities.get(client.sessionId),
      p = id && this.simulation.players.get(id);
    if (p) {
      p.queue.length = 0;
      p.input = { ...p.input, x: 0, z: 0, jump: false, reel: false };
      p.controller.stopMovement();
    }
    if (this.faulted || code === 4002 || code === 4009 || code === 4503) return;
    await this.allowReconnection(client, 20);
  }
  onReconnect(client: Client): void {
    this.profiler.attach(client);
    const id = this.identities.get(client.sessionId),
      p = id && this.simulation.players.get(id);
    if (p) {
      p.queue.length = 0;
      p.lastReceived = p.seq;
    }
    const sub = this.regions.get(client.sessionId);
    if (sub) sub.initialized = false;
    this.signatures.get(client.sessionId)?.clear();
    // Full authoritative read models are resent, not only a new position.
    if (!this.busy) this.publish(true);
  }
  async onLeave(client: Client): Promise<void> {
    this.revokeTestTools(client);
    this.actions = this.actions.filter((a) => a.client !== client);
    await this.acquire();
    const id = this.identities.get(client.sessionId);
    this.busy = true;
    try {
      if (id) {
        this.simulation.leave(id);
        this.state.players.delete(id);
      }
      this.cleanup(client);
      if (id && !this.faulted) await this.save();
    } catch {
      this.storageFailure();
    } finally {
      this.busy = false;
      void this.drainActions();
    }
  }
  private cleanup(client: Client): void {
    this.sharedViews.release(client);
    this.identities.delete(client.sessionId);
    this.interest.delete(client.sessionId);
    this.regions.delete(client.sessionId);
    this.signatures.delete(client.sessionId);
    this.limits.delete(client.sessionId);
    this.profiler.detach(client);
  }
  private async acquire(): Promise<void> {
    while (this.busy && !this.faulted)
      await new Promise((r) => setTimeout(r, 5));
    this.busy = true;
  }
  private async drainActions(): Promise<void> {
    if (this.busy || this.faulted || !this.actions.length) return;
    this.busy = true;
    try {
      while (this.actions.length && !this.faulted) {
        const responses: { client: Client; result: ActionResult }[] = [];
        let changed = false;
        for (let i = 0; i < 8 && this.actions.length; i++) {
          const action = this.actions.shift()!,
            id = this.identities.get(action.client.sessionId),
            actor = id && this.simulation.players.get(id);
          if (!actor) continue;
          const player = this.simulation.domain.players.get(actor.id)!,
            fingerprint = JSON.stringify(action.command);
          const prior = player.receipts.find((r) => r.seq === action.seq);
          if (prior) {
            this.metrics.duplicateActions++;
            responses.push({
              client: action.client,
              result:
                prior.fingerprint === fingerprint
                  ? prior.result
                  : {
                      seq: action.seq,
                      ok: false,
                      error: "Idempotency key reused for a different operation",
                    },
            });
            continue;
          }
          if (
            action.seq <= player.actionSeq ||
            action.seq > player.actionSeq + 32
          ) {
            responses.push({
              client: action.client,
              result: {
                seq: action.seq,
                ok: false,
                error: "Stale or out-of-order operation",
              },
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
          }
          const start = performance.now(),
            result = {
              seq: action.seq,
              ...this.simulation.domain.command(
                actor,
                action.command,
                this.testAdministrators.has(action.client.sessionId),
              ),
            };
          this.profiler.record(
            "inventoryOperationMs",
            performance.now() - start,
          );
          player.actionSeq = action.seq;
          player.receipts.push({ seq: action.seq, fingerprint, result });
          if (player.receipts.length > 64) player.receipts.shift();
          responses.push({ client: action.client, result });
          changed = true;
        }
        if (changed) {
          const start = performance.now();
          await this.save();
          this.metrics.actionMs = performance.now() - start;
          this.publish(true);
        }
        for (const { client, result } of responses)
          client.send("actionResult", result);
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
    for (const client of this.clients)
      client.leave(
        4503,
        "Persistence unavailable; rejoin after server recovery",
      );
  }
  private changed(client: Client, key: string, value: unknown): boolean {
    const cache = this.signatures.get(client.sessionId)!;
    const signature = JSON.stringify(value);
    if (cache.get(key) === signature) return false;
    cache.set(key, signature);
    return true;
  }
  private context(p: ServerPlayer): WorldContext {
    const d = this.simulation.domain,
      pos = d.position(p);
    const nearby = d.buildings
      .nearby(pos[0], pos[2], this.deps.config.INTERACTION_RADIUS)
      .filter(
        (b) =>
          Math.hypot(
            pos[0] - b.position[0],
            pos[1] - b.position[1],
            pos[2] - b.position[2],
          ) <= 4,
      );
    const tech = d.stations.snapshot();
    return {
      technology: {
        ...tech,
        stations: Object.fromEntries(
          nearby
            .filter((b) => !!tech.stations[b.id])
            .map((b) => [b.id, tech.stations[b.id]]),
        ),
      },
      containers: nearby
        .filter((b) => !!b.container)
        .map((b) => ({ id: b.id, container: b.container! })),
      fishing: d.fishingState(p.id),
      elapsed: d.clock.state.elapsed,
      weatherTime: d.weather.time,
      weather: d.weather.snapshot(),
    };
  }
  private publish(force = false): void {
    if (this.faulted) return;
    const start = performance.now(),
      now = performance.now(),
      d = this.simulation.domain,
      cfg = this.deps.config;
    const low = force || now - this.lowAt >= 1000,
      medium = force || now - this.reconcileAt >= 500;
    if (medium) {
      this.reconcileAt = now;
      d.reconcileBuildings();
    }
    if (low) {
      this.lowAt = now;
      this.replication.refresh();
    }
    this.state.tick = this.simulation.tick;
    if (low) {
      this.state.elapsed = this.simulation.elapsed;
      this.state.weatherTime = d.weather.time;
    }
    const live = new Set<string>();
    for (const [id, p] of this.simulation.players) {
      const net = this.state.players.get(id);
      if (!net) continue;
      Object.assign(net, this.simulation.self(p));
      const key = `p:${id}`;
      live.add(key);
      this.grid.upsert(key, net, net.x, net.z);
    }
    for (const [id, a] of d.animals.active) {
      let net = this.state.animals.get(id);
      if (!net) {
        net = new NetworkAnimal();
        this.state.animals.set(id, net);
      }
      const high =
        [...this.simulation.players.values()].some(
          (p) =>
            Math.hypot(
              p.controller.position.x - a.record.position[0],
              p.controller.position.z - a.record.position[2],
            ) < cfg.INTERACTION_RADIUS,
        ) ||
        a.ai.state === "Chase" ||
        a.ai.state === "Attack";
      if (
        high ||
        !net.tick ||
        this.simulation.tick - net.tick >=
          Math.max(1, Math.floor(cfg.TICK_RATE / 6))
      ) {
        const motion = {
          x: Math.round(a.record.position[0] * 1000) / 1000,
          y: Math.round(a.record.position[1] * 1000) / 1000,
          z: Math.round(a.record.position[2] * 1000) / 1000,
          yaw: Math.round(a.ai.yaw * 1000) / 1000,
          speed: Math.round(a.ai.speed * 100) / 100,
          state: a.ai.state,
          health: a.record.health,
        };
        if (
          Object.entries(motion).some(
            ([key, value]) =>
              (net as unknown as Record<string, unknown>)[key] !== value,
          )
        )
          Object.assign(net, motion, { tick: this.simulation.tick });
      }
      const key = `a:${id}`;
      live.add(key);
      this.grid.upsert(key, net, net.x, net.z);
    }
    for (const id of this.state.animals.keys())
      if (!d.animals.active.has(id)) this.state.animals.delete(id);
    const shots = d.combat.projectiles,
      shotIds = new Set(shots.map((s) => s.id));
    for (const s of shots) {
      let net = this.state.projectiles.get(s.id);
      if (!net) {
        net = new NetworkProjectile();
        this.state.projectiles.set(s.id, net);
      }
      Object.assign(net, {
        ...s.position,
        vx: s.velocity.x,
        vy: s.velocity.y,
        vz: s.velocity.z,
      });
      const key = `s:${s.id}`;
      live.add(key);
      this.grid.upsert(key, net, net.x, net.z);
    }
    for (const id of this.state.projectiles.keys())
      if (!shotIds.has(id)) this.state.projectiles.delete(id);
    this.grid.retain(live);
    const feedback = d.feedback
      .splice(0)
      .map((event) => ({ id: ++this.eventSeq, event }));
    const metricsDue = now - this.metricsAt >= 1000;
    if (metricsDue) this.metricsAt = now;
    for (const client of this.clients) {
      const id = this.identities.get(client.sessionId),
        p = id && this.simulation.players.get(id),
        seen = this.interest.get(client.sessionId),
        sub = this.regions.get(client.sessionId);
      if (!p || !seen || !sub) continue;
      const aoiStart = performance.now(),
        at = p.controller.position;
      const visible = this.grid.interest(
        at.x,
        at.z,
        seen,
        cfg.AOI_RADIUS,
        cfg.AOI_RADIUS + cfg.AOI_HYSTERESIS,
      );
      const own = this.state.players.get(p.id);
      if (own) visible.set(`p:${p.id}`, own);
      this.interest.set(client.sessionId, new Set(visible.keys()));
      this.sharedViews.assign(client, visible);
      this.metrics.aoiMs = performance.now() - aoiStart;
      this.profiler.record("aoiMs", this.metrics.aoiMs);
      client.send("self", this.simulation.self(p));
      const vehicles = { version: 1 as const, records: [...d.vehicles.records.values()].filter(v => Math.hypot(v.position[0] - at.x, v.position[2] - at.z) < Math.min(448, cfg.AOI_RADIUS)) };
      const snapshot = { ...vehicles, seats: [...this.simulation.vehicles.riders.values()].filter(r => vehicles.records.some(v => v.id === r.vehicle)).map(r => ({ player: r.id, vehicle: r.vehicle, seat: r.seat })) };
      if (this.changed(client, "vehicles", snapshot)) client.send("vehicles", snapshot);
      if (low || medium || !sub.initialized) {
        const packet = this.replication.packet(p, sub);
        if (packet.reset || packet.updates.length || packet.removed.length)
          client.send("worldDelta", packet);
      }
      const animalIds = [...visible.keys()]
        .filter((k) => k.startsWith("a:"))
        .map((k) => k.slice(2))
        .sort();
      const catalogSignature = animalIds
        .map((id) => {
          const a = d.animals.active.get(id)!;
          return `${id}:${a.record.dead}:${a.record.harvested}:${a.record.generation}`;
        })
        .join("|");
      if (this.changed(client, "catalog", catalogSignature))
        client.send(
          "animalCatalog",
          animalIds.map((id) => {
            const a = d.animals.active.get(id)!;
            return {
              record: structuredClone(a.record),
              state: a.ai.state,
              yaw: a.ai.yaw,
              speed: a.ai.speed,
            };
          }),
        );
      if (low || !sub.initialized) {
        const { receipts: _, ...gameplay } = d.snapshotPlayer(p.id);
        gameplay.testTools = {
          authorized: this.testAdministrators.has(client.sessionId),
          freeBuild: d.players.get(p.id)!.freeBuild,
        };
        if (gameplay.progression) {
          const s = gameplay.progression;
          gameplay.progression = {
            ...s,
            receipts: [],
            budgets: {},
            buildCells: [],
            movement: { swimming: 0, endurance: 0 },
          };
        }
        const progression = d.players.get(p.id)!.progression;
        gameplay.progressionTelemetry = {
          metrics: { ...progression.metrics },
          events: progression.events.slice(-16),
        };
        if (this.changed(client, "gameplay", gameplay))
          client.send("gameplay", gameplay);
        const context = this.context(p);
        if (this.changed(client, "context", context))
          client.send("context", context);
      }
      if (d.players.get(p.id)?.fishing.phase !== "idle")
        client.send("fishing", d.fishingState(p.id));
      for (const event of feedback) {
        const point =
          event.event.kind === "combat"
            ? event.event.result.event.position
            : event.event.point;
        if (Math.hypot(point[0] - at.x, point[2] - at.z) <= cfg.AOI_RADIUS)
          client.send("feedback", event);
      }
      if (metricsDue) client.send("serverMetrics", this.clientMetrics(client));
    }
    this.metrics.replicationMs = performance.now() - start;
    this.profiler.record("replicationMs", this.metrics.replicationMs);
    if (!this.terrainBusy) {
      this.terrainBusy = true;
      void this.simulation.terrain
        .update(
          [...this.simulation.players.values()].map(
            (p) => p.controller.position,
          ),
        )
        .catch((e) =>
          console.error(
            "Terrain stream failed",
            e instanceof Error ? e.message : "worker error",
          ),
        )
        .finally(() => {
          this.terrainBusy = false;
        });
    }
  }
  private clientMetrics(client: Client) {
    const traffic = this.profiler.traffic.get(client.sessionId);
    return {
      ...this.metrics,
      tick: this.simulation.tick,
      players: this.simulation.players.size,
      vehicleActive: this.simulation.vehicles.stats.active,
      vehicleSleeping: this.simulation.vehicles.stats.sleeping,
      vehiclePhysicsMs: this.simulation.vehicles.stats.physicsMs,
      vehicleQueries: this.simulation.vehicles.stats.collisionQueries,
      entities:
        this.state.players.size +
        this.state.animals.size +
        this.state.projectiles.size,
      aoiRegions: this.regions.get(client.sessionId)?.revisions.size ?? 0,
      sharedViews: this.sharedViews.size,
      serializationMs: this.profiler.summary("serializationMs")?.average ?? 0,
      databaseMs: this.deps.database.queryMs ?? null,
      bytesOut: traffic?.bytes ?? 0,
      messagesOut: traffic?.messages ?? 0,
      queuedBytes: traffic?.queued ?? 0,
      lastPatchBytes: traffic?.lastPatch ?? 0,
      tickP95: this.profiler.summary("tickMs")?.p95 ?? 0,
    };
  }
  operatorMetrics() {
    return {
      ...this.metrics,
      messagesOut: this.profiler.messagesOut,
      bytesOut: this.profiler.bytesOut,
      tick: this.simulation.tick,
      activeEntities:
        this.state.players.size +
        this.state.animals.size +
        this.state.projectiles.size,
      aoiCells: this.grid.cells.size,
      sharedViews: this.sharedViews.size,
      actionQueue: this.actions.length,
      distributions: Object.fromEntries(
        [...this.profiler.samples.keys()].map((key) => [
          key,
          this.profiler.summary(key),
        ]),
      ),
      clients: [...this.profiler.traffic.values()],
    };
  }
  save(): Promise<void> {
    if (this.faulted)
      return Promise.reject(new Error("Persistence fault: restart required"));
    const snapshot = this.simulation.snapshot(),
      start = performance.now();
    this.saving = this.saving.then(() =>
      this.deps.database.save(
        this.deps.config.WORLD_ID,
        this.metadataRecord(),
        snapshot,
      ),
    );
    return this.saving.then(() => {
      this.metrics.commits++;
      this.profiler.record("databaseMs", performance.now() - start);
    });
  }
  async onDispose(): Promise<void> {
    try {
      try {
        await this.saving;
      } catch (error) {
        if (!this.faulted) throw error;
      }
      if (!this.faulted) await this.save();
    } finally {
      await this.simulation.dispose();
    }
  }
}
