import { profiler } from "../profiling/PerformanceProfiler";
import { Client, type Room } from "@colyseus/sdk";
import { NetworkWorld } from "./State";
import { contentManifest, contentParts } from "./ContentManifest";
import {
  PROTOCOL_VERSION,
  SIMULATION_REVISION,
  type MoveInput,
  type SelfState,
  type WorldWelcome,
  type GameCommand,
  type ActionResult,
} from "./Protocol";
import type {
  PlayerGameplay,
  NearbyWorld,
  WorldFeedback,
} from "./GameplayState";
import {
  networkDiagnostics as diagnostics,
  payloadCategory,
} from "./NetworkDiagnostics";
import { DEFAULT_GUEST_PROFILE, guestCredentialKey } from "./GuestProfiles";
import {
  ClientRegionCache,
  type WorldDelta,
  type WorldContext,
} from "./WorldReplication";
import { MessageScheduler } from "./MessageScheduler";
export class MultiplayerSession {
  room?: Room<unknown, NetworkWorld>;
  welcome?: WorldWelcome;
  serverMods: unknown = [];
  self?: SelfState;
  gameplay?: PlayerGameplay;
  nearby?: NearbyWorld;
  onGameplay: (s: PlayerGameplay) => void = () => {};
  onVehicles: (s: import("../vehicles/VehicleStore").VehicleSnapshot) => void = () => {};
  vehicles?: import("../vehicles/VehicleStore").VehicleSnapshot;
  onNearby: (s: NearbyWorld) => void = () => {};
  onFeedback: (event: WorldFeedback) => void = () => {};
  onAnimalCatalog: (animals: NearbyWorld["animals"]) => void = () => {};
  private regions = new ClientRegionCache();
  private context?: WorldContext;
  private catalog: NearbyWorld["animals"] = [];
  private lastFeedback = 0;
  private resyncAt = 0;
  private incomingSchedule = new MessageScheduler(import.meta.env.DEV);
  private outgoingSchedule = new MessageScheduler(import.meta.env.DEV);
  onAction: (r: ActionResult) => void = () => {};
  private actionSeq = 0;
  private pending = new Map<
    number,
    {
      resolve: (r: ActionResult) => void;
      timer: ReturnType<typeof setTimeout>;
      command: GameCommand;
    }
  >();
  state = "Disconnected";
  onSelf: (s: SelfState) => void = () => {};
  onSnapshot: (s: NetworkWorld) => void = () => {};
  onStatus: (s: string) => void = () => {};
  rtt = 0;
  jitter = 0;
  incoming = 0;
  outgoing = 0;
  snapshots = 0;
  private patches = 0;
  serverMetrics: Record<string, number | null> = {};
  simulation = this.outgoingSchedule.settings;
  private ping?: ReturnType<typeof setInterval>;
  private closed = false;
  constructor(
    readonly endpoint: string,
    readonly profileId = DEFAULT_GUEST_PROFILE,
  ) {}
  private status(state: string): void {
    this.state = state;
    diagnostics.state = state;
    this.onStatus(state);
  }
  async connect(name: string): Promise<WorldWelcome> {
    this.status("Connecting");
    diagnostics.endpoint = this.endpoint;
    const base = new URL(this.endpoint);
    if (
      !["http:", "https:"].includes(base.protocol) ||
      base.username ||
      base.password ||
      base.search ||
      base.hash
    )
      throw new Error(
        "Use an HTTP(S) server URL without credentials or query parameters",
      );
    if (location.protocol === "https:" && base.protocol !== "https:")
      throw new Error("HTTPS page requires an HTTPS/WSS server");
    const origin = base.href.replace(/\/$/, ""),
      key = guestCredentialKey(origin, this.profileId);
    let token = localStorage.getItem(key);
    const content = await contentManifest();
    if (!token) {
      const res = await fetch(`${origin}/guest`, {
        method: "POST",
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw new Error(`Guest registration failed (${res.status})`);
      token = ((await res.json()) as { token: string }).token;
      localStorage.setItem(key, token);
    }
    const response = await fetch(`${origin}/session`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok)
      throw new Error(`Server unavailable (${response.status})`);
    const info = (await response.json()) as {
      roomId: string;
      content: string;
      parts?: Record<string, string>;
      mods?: unknown;
    };
    this.serverMods = info.mods ?? [];
    if (info.content !== content) {
      const parts = await contentParts(),
        different = Object.keys(parts).filter(
          (key) => info.parts?.[key] !== parts[key],
        );
      throw new Error(
        `Content/mod versions differ (${different.join(", ") || "mod profile/revision"}). Use the server's matching client build and gameplay mod profile.`,
      );
    }
    const client = new Client(origin, {
      fetchFn: (url, options) =>
        fetch(url, {
          ...options,
          signal: options?.signal
            ? AbortSignal.any([options.signal, AbortSignal.timeout(15000)])
            : AbortSignal.timeout(15000),
        }),
    });
    let expired = false,
      joinTimer: ReturnType<typeof setTimeout> | undefined;
    const join = client.joinById<NetworkWorld>(
      info.roomId,
      {
        protocol: PROTOCOL_VERSION,
        revision: SIMULATION_REVISION,
        content,
        token,
        name,
      },
      NetworkWorld,
    );
    const room = await Promise.race([
      join.then((room) => {
        if (expired || this.closed) {
          void room.leave();
          throw new Error("Connection cancelled");
        }
        return room;
      }),
      new Promise<never>((_, reject) => {
        joinTimer = setTimeout(() => {
          expired = true;
          reject(new Error("Server connection timed out"));
        }, 20000);
      }),
    ]).finally(() => {
      if (joinTimer) clearTimeout(joinTimer);
    });
    this.room = room;
    room.reconnection.minUptime = 0;
    diagnostics.roomId = room.roomId;
    // Public SDK transport hooks observe encoded application payloads. These
    // counts intentionally exclude TCP/TLS/WebSocket framing and handshakes.
    const receive = room.connection.events.onmessage;
    room.connection.events.onmessage = (event: { data: ArrayBuffer }) => {
      diagnostics.inBytes += event.data.byteLength;
      diagnostics.inMessages++;
      const bytes = new Uint8Array(event.data),
        category = payloadCategory(bytes);
      diagnostics.incomingCategories[category] =
        (diagnostics.incomingCategories[category] ?? 0) + bytes.byteLength;
      if (category === "schemaPatch") {
        this.patches++;
        diagnostics.lastPatchBytes = bytes.byteLength;
        diagnostics.maxPatchBytes = Math.max(
          diagnostics.maxPatchBytes,
          bytes.byteLength,
        );
      }
      Object.assign(this.incomingSchedule.settings, this.simulation, {
        inputLossPercent: 0,
      });
      this.incomingSchedule.schedule(() => {
        if (!this.closed) receive?.(event);
      });
    };
    const send = room.connection.send.bind(room.connection);
    room.connection.send = (data) => {
      diagnostics.outBytes += data.byteLength;
      diagnostics.outMessages++;
      send(data);
    };
    room.onStateChange((s) => {
      this.snapshots++;
      diagnostics.lastSnapshotAt = performance.now();
      diagnostics.simulationTick = s.tick;
      this.onSnapshot(s);
    });
    room.onMessage<import("../vehicles/VehicleStore").VehicleSnapshot>("vehicles", s => { this.vehicles = s; this.onVehicles(s); profiler.setCounter("vehicles.networkBytesPerSecond", diagnostics.categories.vehicles ?? 0); });
    room.onMessage<SelfState>("self", (s) => {
      this.self = s;
      this.incoming++;
      this.onSelf(s);
    });
    room.onMessage<PlayerGameplay>("gameplay", (s) => {
      this.gameplay = s;
      // Once no requests are in flight, canonical state also closes sequence
      // gaps left by rate/queue rejections without inventing new identities.
      this.actionSeq = this.pending.size
        ? Math.max(this.actionSeq, s.actionSeq)
        : s.actionSeq;
      this.onGameplay(s);
    });
    room.onMessage<NearbyWorld>("nearby", (s) => {
      this.nearby = s;
      this.onNearby(s);
    });
    room.onMessage<WorldDelta>("worldDelta", (packet) => {
      if (!this.regions.apply(packet) && performance.now() > this.resyncAt) {
        this.resyncAt = performance.now() + 2000;
        room.send("resync");
      }
      this.projectWorld();
    });
    room.onMessage<WorldContext>("context", (context) => {
      this.context = context;
      this.projectWorld();
    });
    room.onMessage<NearbyWorld["animals"]>("animalCatalog", (catalog) => {
      this.catalog = catalog;
      this.onAnimalCatalog(catalog);
      if (this.nearby) this.nearby.animals = catalog;
    });
    room.onMessage<{ id: number; event: WorldFeedback }>(
      "feedback",
      (packet) => {
        if (packet.id <= this.lastFeedback) return;
        this.lastFeedback = packet.id;
        this.onFeedback(packet.event);
      },
    );
    room.onMessage<NearbyWorld["fishing"]>("fishing", (s) => {
      if (this.nearby) this.nearby.fishing = s;
    });
    room.onMessage<ActionResult>("actionResult", (r) => {
      const pending = this.pending.get(r.seq);
      if (pending) {
        clearTimeout(pending.timer);
        pending.resolve(r);
        this.pending.delete(r.seq);
      }
      this.onAction(r);
    });
    room.onMessage<Record<string, number | null>>("serverMetrics", (s) => {
      this.serverMetrics = s;
      for (const key of ["vehicleActive", "vehicleSleeping", "vehiclePhysicsMs", "vehicleQueries"]) profiler.setCounter("vehicles.server." + key, s[key] ?? 0);
      Object.assign(diagnostics, {
        tickMs: s.tickMs ?? 0,
        overruns: s.overruns ?? 0,
        aoiRegions: s.aoiRegions ?? 0,
        serverPlayers: s.players ?? 0,
        serverEntities: s.entities ?? 0,
        sharedViews: s.sharedViews ?? 0,
        serializationMs: s.serializationMs ?? null,
        databaseMs: s.databaseMs ?? null,
        queuedBytes: s.queuedBytes ?? 0,
      });
    });
    room.onMessage<number>("pong", (sent) => {
      const next = performance.now() - sent;
      this.jitter += (Math.abs(next - this.rtt) - this.jitter) * 0.2;
      this.rtt = next;
    });
    room.onDrop(() => {
      this.incomingSchedule.clear();
      this.outgoingSchedule.clear();
      this.status("Reconnecting");
    });
    room.onReconnect(() => {
      diagnostics.reconnects++;
      this.status("Connected");
      for (const [seq, p] of this.pending)
        room.send("action", { seq, command: p.command });
      room.send("resync");
    });
    room.onLeave(() => {
      this.status("Disconnected");
      this.incomingSchedule.clear();
      this.outgoingSchedule.clear();
      if (this.ping) clearInterval(this.ping);
    });
    room.onError((_code, message) =>
      this.status(message ?? "Connection error"),
    );
    const welcome = await new Promise<WorldWelcome>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("World handshake timed out")),
        15000,
      );
      room.onMessage<WorldWelcome>("welcome", (value) => {
        clearTimeout(timeout);
        resolve(value);
      });
    }).catch(async (e) => {
      await room.leave();
      throw e;
    });
    if (this.closed) {
      await room.leave();
      throw new Error("Connection cancelled");
    }
    this.welcome = welcome;
    this.status("Connected");
    let previous = {
      time: performance.now(),
      bytesIn: diagnostics.inBytes,
      bytesOut: diagnostics.outBytes,
      msgIn: diagnostics.inMessages,
      msgOut: diagnostics.outMessages,
      snapshots: this.patches,
      categories: { ...diagnostics.incomingCategories },
    };
    this.ping = setInterval(() => {
      const now = performance.now(),
        dt = (now - previous.time) / 1000;
      diagnostics.incomingBytesPerSecond =
        (diagnostics.inBytes - previous.bytesIn) / dt;
      diagnostics.outgoingBytesPerSecond =
        (diagnostics.outBytes - previous.bytesOut) / dt;
      diagnostics.incomingMessagesPerSecond =
        (diagnostics.inMessages - previous.msgIn) / dt;
      diagnostics.outgoingMessagesPerSecond =
        (diagnostics.outMessages - previous.msgOut) / dt;
      diagnostics.snapshotsPerSecond = (this.patches - previous.snapshots) / dt;
      diagnostics.categories = Object.fromEntries(
        Object.entries(diagnostics.incomingCategories).map(([key, value]) => [
          key,
          (value - (previous.categories[key] ?? 0)) / dt,
        ]),
      );
      previous = {
        time: now,
        bytesIn: diagnostics.inBytes,
        bytesOut: diagnostics.outBytes,
        msgIn: diagnostics.inMessages,
        msgOut: diagnostics.outMessages,
        snapshots: this.patches,
        categories: { ...diagnostics.incomingCategories },
      };
      diagnostics.rtt = this.rtt;
      diagnostics.jitter = this.jitter;
      if (this.state === "Connected")
        this.outgoingSchedule.schedule(() => {
          if (this.state === "Connected") room.send("ping", now);
        });
    }, 1000);
    return welcome;
  }
  async authenticateTestTools(
    key: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const room = this.room;
    if (!room || this.state !== "Connected")
      return { ok: false, error: "Connect to the server first" };
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        off();
        resolve({ ok: false, error: "Server did not confirm test access" });
      }, 6000);
      const off = room.onMessage<{ ok: boolean; error?: string }>(
        "testToolsAuthResult",
        (result) => {
          clearTimeout(timer);
          off();
          resolve(result);
        },
      );
      // Ephemeral authentication message: never put the key in command receipts, saves or browser storage.
      room.send("testToolsAuth", key);
    });
  }
  input(value: MoveInput): void {
    if (this.state !== "Connected") return;
    const send = () => {
      if (this.state === "Connected") {
        this.room?.send("input", value);
        this.outgoing++;
      }
    };
    this.outgoingSchedule.schedule(send, true);
  }
  command(command: GameCommand): Promise<ActionResult> {
    if (this.state !== "Connected" || !this.gameplay || this.pending.size >= 8)
      return Promise.resolve({
        seq: 0,
        ok: false,
        error: "Wait for the server",
      });
    const seq = ++this.actionSeq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(seq);
        resolve({
          seq,
          ok: false,
          error:
            "Confirmation timed out; reconnect to check authoritative state",
        });
      }, 15000);
      this.pending.set(seq, { resolve, timer, command });
      this.outgoingSchedule.schedule(() => {
        if (this.state === "Connected")
          this.room!.send("action", { seq, command });
      });
    });
  }
  async disconnect(): Promise<void> {
    this.closed = true;
    this.incomingSchedule.clear();
    this.outgoingSchedule.clear();
    if (this.ping) clearInterval(this.ping);
    for (const [seq, p] of this.pending) {
      clearTimeout(p.timer);
      p.resolve({ seq, ok: false, error: "Disconnected" });
    }
    this.pending.clear();
    await this.room?.leave();
    this.status("Disconnected");
  }
  private projectWorld(): void {
    if (!this.context) return;
    this.nearby = this.regions.project(this.context, this.catalog);
    this.onNearby(this.nearby);
  }
  get weatherIntensity(): number | undefined {
    return this.context?.weather.settings.intensity;
  }
}
