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
import { networkDiagnostics as diagnostics } from "./NetworkDiagnostics";
import { DEFAULT_GUEST_PROFILE, guestCredentialKey } from "./GuestProfiles";
export class MultiplayerSession {
  room?: Room<unknown, NetworkWorld>;
  welcome?: WorldWelcome;
  self?: SelfState;
  gameplay?: PlayerGameplay;
  nearby?: NearbyWorld;
  onGameplay: (s: PlayerGameplay) => void = () => {};
  onNearby: (s: NearbyWorld) => void = () => {};
  onFeedback: (event: WorldFeedback) => void = () => {};
  onAction: (r: ActionResult) => void = () => {};
  private actionSeq = 0;
  private pending = new Map<
    number,
    { resolve: (r: ActionResult) => void; timer: ReturnType<typeof setTimeout> }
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
  serverMetrics: Record<string, number> = {};
  simulation = { latencyMs: 0, jitterMs: 0, inputLossPercent: 0 };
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
    };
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
    // Public SDK transport hooks observe encoded application payloads. These
    // counts intentionally exclude TCP/TLS/WebSocket framing and handshakes.
    const receive = room.connection.events.onmessage;
    room.connection.events.onmessage = (event: { data: ArrayBuffer }) => {
      diagnostics.inBytes += event.data.byteLength;
      diagnostics.inMessages++;
      return receive?.(event);
    };
    const send = room.connection.send.bind(room.connection);
    room.connection.send = (data) => {
      diagnostics.outBytes += data.byteLength;
      diagnostics.outMessages++;
      send(data);
    };
    room.onStateChange((s) => {
      this.snapshots++;
      this.onSnapshot(s);
    });
    room.onMessage<SelfState>("self", (s) => {
      this.self = s;
      this.incoming++;
      this.onSelf(s);
    });
    room.onMessage<PlayerGameplay>("gameplay", (s) => {
      this.gameplay = s;
      this.actionSeq = Math.max(this.actionSeq, s.actionSeq);
      this.onGameplay(s);
    });
    room.onMessage<NearbyWorld>("nearby", (s) => {
      this.nearby = s;
      this.onNearby(s);
    });
    room.onMessage<WorldFeedback>("feedback", (event) =>
      this.onFeedback(event),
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
    room.onMessage<Record<string, number>>("serverMetrics", (s) => {
      this.serverMetrics = s;
    });
    room.onMessage<number>("pong", (sent) => {
      const next = performance.now() - sent;
      this.jitter += (Math.abs(next - this.rtt) - this.jitter) * 0.2;
      this.rtt = next;
    });
    room.onDrop(() => this.status("Reconnecting"));
    room.onReconnect(() => this.status("Connected"));
    room.onLeave(() => {
      this.status("Disconnected");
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
      snapshots: this.snapshots,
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
      diagnostics.snapshotsPerSecond =
        (this.snapshots - previous.snapshots) / dt;
      previous = {
        time: now,
        bytesIn: diagnostics.inBytes,
        bytesOut: diagnostics.outBytes,
        msgIn: diagnostics.inMessages,
        msgOut: diagnostics.outMessages,
        snapshots: this.snapshots,
      };
      diagnostics.rtt = this.rtt;
      diagnostics.jitter = this.jitter;
      room.send("ping", now);
    }, 1000);
    return welcome;
  }
  input(value: MoveInput): void {
    if (this.state !== "Connected") return;
    const send = () => {
      if (this.state === "Connected") {
        this.room?.send("input", value);
        this.outgoing++;
      }
    };
    if (!import.meta.env.DEV) {
      send();
      return;
    }
    const sample = (Math.sin(value.seq * 12.9898) * 43758.5453) % 1;
    if (Math.abs(sample) * 100 < this.simulation.inputLossPercent) return;
    const delay = Math.max(
      0,
      this.simulation.latencyMs + sample * this.simulation.jitterMs,
    );
    if (delay) setTimeout(send, delay);
    else send();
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
      this.pending.set(seq, { resolve, timer });
      this.room!.send("action", { seq, command });
    });
  }
  async disconnect(): Promise<void> {
    this.closed = true;
    if (this.ping) clearInterval(this.ping);
    for (const [seq, p] of this.pending) {
      clearTimeout(p.timer);
      p.resolve({ seq, ok: false, error: "Disconnected" });
    }
    this.pending.clear();
    await this.room?.leave();
    this.status("Disconnected");
  }
}
