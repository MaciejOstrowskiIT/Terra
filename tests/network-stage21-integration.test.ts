import { beforeAll, afterAll, it, expect, vi } from "vitest";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import { randomUUID } from "node:crypto";
import { createGameServer } from "../server/Server";
import { PostgresDatabase, MemoryDatabase } from "../server/Database";
import { serverConfig } from "../server/Config";
import type { GameRoom } from "../server/GameRoom";
import { NetworkWorld } from "../src/network/State";
import {
  PROTOCOL_VERSION,
  SIMULATION_REVISION,
  idleMove,
  type SelfState,
  type ActionResult,
  type GameCommand,
} from "../src/network/Protocol";
import type { PlayerGameplay } from "../src/network/GameplayState";
import {
  ClientRegionCache,
  type WorldDelta,
  type WorldContext,
} from "../src/network/WorldReplication";
import { InventoryService } from "../src/inventory/InventoryService";
import { buildingRegistry } from "../src/building/BuildingRegistry";
import { terrainPlacementCheck } from "../src/building/BuildingPhysics";
import { MultiplayerSession } from "../src/network/MultiplayerSession";
const base = "http://127.0.0.1:2574",
  world = `stage21-${randomUUID()}`;
let server: Awaited<ReturnType<typeof createGameServer>>;
let database: PostgresDatabase | MemoryDatabase;
const config = () =>
  serverConfig({
    PORT: "2574",
    WORLD_ID: world,
    WORLD_SEED: "ggagag",
    MAX_PLAYERS: "8",
  });
const authority = () => matchMaker.getLocalRoomById(server.roomId) as GameRoom;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, timeout = 12000) {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > timeout) throw Error("Condition timed out");
    await sleep(15);
  }
}
interface Bot {
  room: Room<unknown, NetworkWorld>;
  token: string;
  id: string;
  name: string;
  move: number;
  action: number;
  pose?: SelfState;
  gameplay?: PlayerGameplay;
  cache: ClientRegionCache;
  context?: WorldContext;
  deltas: WorldDelta[];
  results: ActionResult[];
  feedback: number[];
}
const bots: Bot[] = [];
let a: Bot, b: Bot;
async function join(name: string, token?: string): Promise<Bot> {
  token ??= (
    (await (await fetch(`${base}/guest`, { method: "POST" })).json()) as {
      token: string;
    }
  ).token;
  const identity = (await database.authenticate(token))!;
  const room = await new Client(base).joinById<NetworkWorld>(
    server.roomId,
    {
      protocol: PROTOCOL_VERSION,
      revision: SIMULATION_REVISION,
      content: server.content,
      token,
      name,
    },
    NetworkWorld,
  );
  room.reconnection.minUptime = 0;
  const bot: Bot = {
    room,
    token,
    id: identity,
    name,
    move: 0,
    action: 0,
    cache: new ClientRegionCache(),
    deltas: [],
    results: [],
    feedback: [],
  };
  bots.push(bot);
  room.onMessage("*", () => {});
  room.onMessage<SelfState>("self", (p) => {
    bot.pose = p;
    bot.move = Math.max(bot.move, p.seq);
  });
  room.onMessage<PlayerGameplay>("gameplay", (g) => {
    bot.gameplay = g;
    bot.action = Math.max(bot.action, g.actionSeq);
  });
  room.onMessage<WorldDelta>("worldDelta", (d) => {
    bot.deltas.push(d);
    expect(bot.cache.apply(d)).toBe(true);
  });
  room.onMessage<WorldContext>("context", (c) => {
    bot.context = c;
  });
  room.onMessage<ActionResult>("actionResult", (r) => bot.results.push(r));
  room.onMessage<{ id: number }>("feedback", (e) => bot.feedback.push(e.id));
  await until(() => !!bot.pose && !!bot.gameplay && !!bot.context);
  return bot;
}
async function command(
  bot: Bot,
  command: GameCommand,
  seq = ++bot.action,
): Promise<ActionResult> {
  const before = bot.results.length;
  bot.room.send("action", { seq, command });
  await until(() => bot.results.slice(before).some((r) => r.seq === seq));
  return bot.results.slice(before).find((r) => r.seq === seq)!;
}
async function idle() {
  await until(() => !(authority() as unknown as { busy: boolean }).busy);
}
async function position(bot: Bot, x: number, z: number) {
  const fixture = authority() as unknown as {
    acquire(): Promise<void>;
    busy: boolean;
    publish(force: boolean): void;
  };
  await fixture.acquire();
  try {
    const sim = authority().simulation,
      p = sim.players.get(bot.id)!;
    p.controller.teleport(x, sim.generator.surface(x, z).height + 0.12, z);
    p.teleport++;
    await sim.terrain.update(
      [...sim.players.values()].map((p) => p.controller.position),
    );
    sim.physics.world.step();
    const hit = sim.physics.ground(x, z, 10000);
    expect(hit).toBeTruthy();
    p.controller.teleport(x, 10000 - hit!.timeOfImpact + 0.08, z);
    fixture.publish(true);
  } finally {
    fixture.busy = false;
  }
}
beforeAll(async () => {
  database = process.env.TEST_DATABASE_URL
    ? new PostgresDatabase(process.env.TEST_DATABASE_URL)
    : new MemoryDatabase();
  if (database instanceof PostgresDatabase) await database.migrate();
  server = await createGameServer(config(), database);
  [a, b] = await Promise.all([join("Alpha"), join("Beta")]);
}, 30000);
afterAll(async () => {
  for (const bot of bots)
    if (bot.room.connection.isOpen) await bot.room.leave().catch(() => {});
  await server?.stop();
}, 30000);

it("shares public schema encodings while keeping inventories private", async () => {
  await until(
    () => a.room.state.players.has(b.id) && b.room.state.players.has(a.id),
  );
  expect(authority().operatorMetrics().sharedViews).toBeLessThanOrEqual(2);
  expect(
    (a.room.state.players.get(b.id) as unknown as { inventory?: unknown })
      .inventory,
  ).toBeUndefined();
  expect(a.context!.containers).toEqual([]);
  expect(a.gameplay!.receipts).toBeUndefined();
});
it("unsubscribes distant avatars and wildlife, retains server entities and restores nearby state", async () => {
  const sim = authority().simulation,
    origin = { ...sim.players.get(b.id)!.controller.position };
  await position(b, origin.x + 420, origin.z);
  await until(
    () => !a.room.state.players.has(b.id) && !b.room.state.players.has(a.id),
  );
  expect(sim.players.has(a.id) && sim.players.has(b.id)).toBe(true);
  await position(b, origin.x, origin.z);
  await until(
    () => a.room.state.players.has(b.id) && b.room.state.players.has(a.id),
  );
  expect(
    [...a.room.state.players.keys()].filter((id) => id === b.id),
  ).toHaveLength(1);
}, 20000);
it("applies numbered input once and separates simulation from network patch rate", async () => {
  const before = a.pose!,
    seq = ++a.move;
  a.room.send("input", { ...idleMove(), seq, z: -1 });
  a.room.send("input", { ...idleMove(), seq, z: -1 });
  await until(() => a.pose!.seq === seq);
  const startTick = a.pose!.tick;
  let patches = 0;
  const onPatch = () => patches++;
  a.room.onStateChange(onPatch);
  await sleep(1050);
  a.room.onStateChange.remove(onPatch);
  expect(a.pose!.tick - startTick).toBeGreaterThanOrEqual(25);
  expect(patches).toBeGreaterThanOrEqual(10);
  expect(patches).toBeLessThanOrEqual(20);
  expect(Math.hypot(a.pose!.x - before.x, a.pose!.z - before.z)).toBeLessThan(
    1,
  );
});
it("serializes shared-container contention and emits authoritative deletion of an empty bag", async () => {
  await idle();
  const sim = authority().simulation,
    d = sim.domain,
    pos = d.position(sim.players.get(a.id)!);
  await position(b, pos[0] + 0.6, pos[2] + 0.6);
  const inv = new InventoryService();
  inv.add("wood", 7);
  const bag = d.buildings.createLoot(
    [pos[0] + 0.5, pos[1], pos[2]],
    inv.snapshot(),
  );
  await until(() => a.cache.regions.size > 0);
  const before = [a, b].reduce(
    (n, p) => n + d.players.get(p.id)!.inventory.count("wood"),
    0,
  );
  const request: GameCommand = {
    type: "quickContainer",
    target: bag,
    from: "container",
    source: 0,
  };
  const results = await Promise.all([command(a, request), command(b, request)]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(
    [a, b].reduce(
      (n, p) => n + d.players.get(p.id)!.inventory.count("wood"),
      0,
    ) - before,
  ).toBe(7);
  expect(d.buildings.get(bag)).toBeUndefined();
  await until(
    () => ![...a.cache.regions.values()].some((r) => r.buildings.has(bag)),
  );
});
it("returns durable receipts on identical retries and rejects a conflicting reuse", async () => {
  const request: GameCommand = { type: "select", slot: 1 },
    seq = a.action + 1;
  const first = await command(a, request);
  expect(first.ok).toBe(true);
  const commits = authority().metrics.commits;
  expect(await command(a, request, seq)).toEqual(first);
  expect(authority().metrics.commits).toBe(commits);
  expect((await command(a, { type: "select", slot: 2 }, seq)).error).toMatch(
    /different operation/,
  );
  expect(authority().simulation.domain.players.get(a.id)!.selectedSlot).toBe(1);
});
it("does not expose distant storage or authorize arbitrary distant mutations", async () => {
  await idle();
  const sim = authority().simulation,
    p = sim.domain.position(sim.players.get(a.id)!);
  const inv = new InventoryService();
  inv.add("stone", 9);
  const bag = sim.domain.buildings.createLoot(
    [p[0] + 50, p[1], p[2]],
    inv.snapshot(),
  );
  expect(
    (
      await command(a, {
        type: "quickContainer",
        target: bag,
        from: "container",
        source: 0,
      })
    ).ok,
  ).toBe(false);
  await until(() =>
    [...a.cache.regions.values()].some((r) => r.buildings.has(bag)),
  );
  expect(a.context!.containers.some((c) => c.id === bag)).toBe(false);
  expect(
    [...a.cache.regions.values()]
      .flatMap((r) => [...r.buildings.values()])
      .find((b) => b.id === bag)!.container,
  ).toBeUndefined();
});
it("rejects unknown definitions and client-submitted damage without mutating authoritative HP", async () => {
  expect(
    (
      await command(a, {
        type: "craft",
        recipe: "untrusted:missing",
        quantity: 1,
      })
    ).ok,
  ).toBe(false);
  const token = (
    (await (await fetch(`${base}/guest`, { method: "POST" })).json()) as {
      token: string;
    }
  ).token;
  const intruder = await join("Intruder", token);
  let left = false;
  intruder.room.onLeave(() => (left = true));
  const hp = a.pose!.health;
  intruder.room.send("action", {
    seq: 1,
    command: { type: "attack", target: a.id, damage: 9999 },
  });
  await until(() => left);
  expect(a.pose!.health).toBe(hp);
});
it("rebuilds AOI and all read models after a transport reconnect, without duplicated avatars", async () => {
  const id = a.id;
  const before = a.deltas.length;
  let reconnected = false;
  a.room.onReconnect(() => (reconnected = true));
  a.room.connection.close(4010, "Controlled integration disconnect");
  await until(() => reconnected, 15000);
  await until(() => a.deltas.slice(before).some((d) => d.reset));
  expect(a.id).toBe(id);
  expect(a.room.state.players.has(id)).toBe(true);
  expect(authority().simulation.players.size).toBe(2);
  expect(a.context).toBeTruthy();
  expect(a.gameplay!.selectedSlot).toBe(1);
}, 20000);
it("resends a consistent snapshot on explicit resync and preserves depleted resources", async () => {
  await idle();
  const sim = authority().simulation,
    p = sim.players.get(a.id)!,
    cx = Math.floor(p.controller.position.x / 128),
    cz = Math.floor(p.controller.position.z / 128);
  const id = `resource-fixture:${cx},${cz}`;
  sim.domain.mutations.set(id, {
    id,
    kind: "tree",
    chunkX: cx,
    chunkZ: cz,
    health: 0,
    maxHealth: 120,
    removed: true,
    awarded: 10,
    totalYield: 10,
  });
  const before = a.deltas.length;
  a.room.send("resync");
  await until(() => a.deltas.slice(before).some((d) => d.reset), 5000);
  await until(() =>
    [...a.cache.regions.values()].some(
      (r) => r.mutations.get(id)?.removed === true,
    ),
  );
  expect(sim.terrain.collision).toBeTruthy();
});
it("keeps regional weather/time equal and never transmits precipitation particles", async () => {
  await until(() => !!a.context && !!b.context);
  expect(
    Math.abs(a.context!.weatherTime - b.context!.weatherTime),
  ).toBeLessThan(1.1);
  expect(Math.abs(a.context!.elapsed - b.context!.elapsed)).toBeLessThan(40);
  expect(a.context!.weather.settings.intensity).toBe(
    authority().simulation.domain.weather.settings.intensity,
  );
  expect(
    (a.context as unknown as { particles?: unknown }).particles,
  ).toBeUndefined();
});
it("preserves durable crafting under bidirectional delay/jitter and movement-message omission", async () => {
  const { token } = await database.guest();
  const id = (await database.authenticate(token))!,
    storage = new Map([[`terra-guest:${base}`, token]]);
  vi.stubGlobal("location", new URL(base));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  const session = new MultiplayerSession(base);
  session.simulation.latencyMs = 75;
  session.simulation.jitterMs = 20;
  session.simulation.inputLossPercent = 25;
  try {
    await session.connect("Delayed crafter");
    await idle();
    const d = authority().simulation.domain;
    d.withPlayer(id, (p) => {
      p.inventory.add("wood", 20);
      p.inventory.add("stone", 20);
    });
    const start = performance.now();
    const result = await session.command({
      type: "craft",
      recipe: "stone-axe",
      quantity: 1,
    });
    expect(result.ok).toBe(true);
    expect(performance.now() - start).toBeGreaterThan(90);
    await until(() => d.players.get(id)!.inventory.count("stone-axe") === 1);
    session.room!.send("action", {
      seq: result.seq,
      command: { type: "craft", recipe: "stone-axe", quantity: 1 },
    });
    await sleep(250);
    expect(d.players.get(id)!.inventory.count("stone-axe")).toBe(1);
    expect(d.players.get(id)!.inventory.count("wood")).toBe(15);
  } finally {
    await session.disconnect();
    vi.unstubAllGlobals();
  }
}, 15000);
it("refuses simultaneous placement at the same location without duplicate structures", async () => {
  await idle();
  const sim = authority().simulation,
    d = sim.domain,
    p = sim.players.get(a.id)!.controller.position;
  let at: [number, number, number] | undefined;
  search: for (let x = p.x + 8; x < p.x + 40; x += 3)
    for (let z = p.z - 24; z < p.z + 24; z += 3) {
      const samples = buildingRegistry
        .get("foundation")!
        .footprint.map(([dx, dz]) => {
          const hit = sim.physics.ground(x + dx, z + dz, 10000);
          return {
            height: hit ? 10000 - hit.timeOfImpact : Infinity,
            normalY: hit?.normal.y ?? 0,
          };
        });
      const candidate = {
        type: "foundation" as const,
        position: [x, Math.max(...samples.map((s) => s.height)) + 0.1, z] as [
          number,
          number,
          number,
        ],
        yaw: 0,
        grounded: true,
        supportIds: [],
      };
      if (
        terrainPlacementCheck(candidate, samples).ok &&
        !sim.water.query(x, candidate.position[1] + 0.1, z).isInside &&
        d.buildingPhysics.validate(
          candidate,
          sim.players.get(a.id)!.controller.collider,
        ).ok
      ) {
        at = candidate.position;
        break search;
      }
    }
  expect(at).toBeDefined();
  await position(a, at![0] - 3, at![2]);
  await position(b, at![0] + 3, at![2]);
  for (const bot of [a, b])
    d.withPlayer(bot.id, (pl) => {
      pl.inventory.add("wood", 100);
      pl.survival.stats.health = 100;
    });
  const result = await Promise.all([
    command(a, {
      type: "build",
      building: "foundation",
      position: at!,
      yaw: 0,
    }),
    command(b, {
      type: "build",
      building: "foundation",
      position: at!,
      yaw: 0,
    }),
  ]);
  expect(
    result.filter((r) => r.ok),
    JSON.stringify(result),
  ).toHaveLength(1);
  expect(
    [...d.buildings.pieces.values()].filter(
      (v) =>
        v.type === "foundation" &&
        Math.hypot(v.position[0] - at![0], v.position[2] - at![2]) < 0.025,
    ).length,
  ).toBe(1);
});
it("cleans up private queues, views and hitboxes on disconnect and restores persisted identity", async () => {
  const token = a.token,
    id = a.id,
    seq = a.action,
    selected = a.gameplay!.selectedSlot;
  await a.room.leave();
  await until(() => !authority().simulation.players.has(id));
  a = await join("Alpha", token);
  expect(a.id).toBe(id);
  expect(a.gameplay!.selectedSlot).toBe(selected);
  expect(a.gameplay!.actionSeq).toBeGreaterThanOrEqual(seq);
  expect(authority().operatorMetrics().actionQueue).toBe(0);
  expect((await command(a, { type: "select", slot: 1 }, seq)).ok).toBe(false); // conflicting prior payload cannot grant anything.
});
it.skipIf(!process.env.TEST_DATABASE_URL)(
  "recovers a new authenticated session after a PostgreSQL-backed process restart",
  async () => {
    const token = a.token,
      id = a.id,
      count = authority()
        .simulation.domain.players.get(id)!
        .inventory.count("wood");
    for (const bot of [a, b]) await bot.room.leave();
    await server.stop();
    database = new PostgresDatabase(process.env.TEST_DATABASE_URL!);
    await database.migrate();
    server = await createGameServer(config(), database);
    a = await join("Alpha after restart", token);
    expect(a.id).toBe(id);
    expect(
      authority().simulation.domain.players.get(id)!.inventory.count("wood"),
    ).toBe(count);
    expect(a.deltas.some((d) => d.reset)).toBe(true);
    expect(a.gameplay!.actionSeq).toBeGreaterThan(0);
  },
  30000,
);
it.skipIf(!process.env.TEST_DATABASE_URL)(
  "never acknowledges an uncommitted operation and restores the last durable state after storage failure",
  async () => {
    await idle();
    const room = authority(),
      token = a.token,
      id = a.id;
    const metadata = {
      version: 1,
      config: config().world,
      content: server.content,
    };
    const durable = await database.load(world, metadata),
      save = database.save.bind(database),
      before = a.results.length;
    const seq = a.action + 1;
    database.save = async () => {
      throw Error("Intentional Stage 21 storage outage");
    };
    try {
      a.room.send("action", { seq, command: { type: "select", slot: 5 } });
      await until(() => room.faulted);
      await until(() => !a.room.connection.isOpen);
      expect(a.results.slice(before).some((r) => r.seq === seq && r.ok)).toBe(
        false,
      );
      const after = await database.load(world, metadata);
      expect(
        (after!.players[id] as { gameplay: PlayerGameplay }).gameplay
          .selectedSlot,
      ).toBe(
        (durable!.players[id] as { gameplay: PlayerGameplay }).gameplay
          .selectedSlot,
      );
    } finally {
      database.save = save;
    }
    await server.stop();
    database = new PostgresDatabase(process.env.TEST_DATABASE_URL!);
    await database.migrate();
    server = await createGameServer(config(), database);
    a = await join("Recovered after outage", token);
    expect(a.id).toBe(id);
    expect(a.gameplay!.selectedSlot).not.toBe(5);
  },
  30000,
);
