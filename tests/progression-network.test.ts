import { beforeAll, afterAll, it, expect } from "vitest";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import { randomUUID } from "node:crypto";
import { createGameServer } from "../server/Server";
import { serverConfig } from "../server/Config";
import {
  MemoryDatabase,
  PostgresDatabase,
  type Database,
} from "../server/Database";
import type { GameRoom } from "../server/GameRoom";
import { NetworkWorld } from "../src/network/State";
import {
  PROTOCOL_VERSION,
  SIMULATION_REVISION,
  type ActionResult,
  type GameCommand,
  type SelfState,
} from "../src/network/Protocol";
import type { PlayerGameplay } from "../src/network/GameplayState";
import {
  emptyProgression,
  XP_THRESHOLDS,
} from "../src/progression/ProgressionService";
import { contentManifest } from "../src/network/ContentManifest";
import { makeItem } from "../src/inventory/InventoryService";
import { stationRegistry, fuelRegistry } from "../src/crafting/StationRegistry";
import { stationSlots } from "../src/crafting/StationService";
const base = "http://127.0.0.1:2575";
const testAdminKey = "test-tools-fixture-" + "x".repeat(40);
const config = serverConfig({
  PORT: "2575",
  WORLD_ID: `progression-${randomUUID()}`,
  WORLD_SEED: "progression-network",
  TEST_TOOLS_ENABLED: "true",
  ADMIN_TOKEN: testAdminKey,
});
let server: Awaited<ReturnType<typeof createGameServer>>, database: Database;
let a: Room<unknown, NetworkWorld>,
  b: Room<unknown, NetworkWorld> | undefined,
  token: string,
  id: string,
  otherId: string;
let gameplay: PlayerGameplay | undefined, pose: SelfState | undefined;
const currentGameplay = (): PlayerGameplay | undefined => gameplay;
const currentPose = (): SelfState | undefined => pose;
const authority = () => matchMaker.getLocalRoomById(server.roomId) as GameRoom;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(predicate: () => boolean): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > 10000) throw Error("Progression sync timed out");
    await wait(20);
  }
}
async function locked(fn: () => void | Promise<void>): Promise<void> {
  const room = authority(),
    lock = room as unknown as { acquire(): Promise<void>; busy: boolean };
  await lock.acquire();
  try {
    await fn();
    await room.save();
  } finally {
    lock.busy = false;
  }
}
async function join(credential: string, name: string) {
  const room = await new Client(base).joinById<NetworkWorld>(
    server.roomId,
    {
      protocol: PROTOCOL_VERSION,
      revision: SIMULATION_REVISION,
      content: server.content,
      token: credential,
      name,
    },
    NetworkWorld,
  );
  room.onMessage("*", () => {});
  return room;
}
function listen() {
  a.onMessage<PlayerGameplay>("gameplay", (p) => {
    gameplay = p;
  });
  a.onMessage<SelfState>("self", (p) => {
    pose = p;
  });
}
async function action(
  command: GameCommand,
  seq = authority().simulation.domain.players.get(id)!.actionSeq + 1,
): Promise<ActionResult> {
  return new Promise((resolve) => {
    const off = a.onMessage<ActionResult>("actionResult", (r) => {
      if (r.seq === seq) {
        off();
        resolve(r);
      }
    });
    a.send("action", { seq, command });
  });
}
beforeAll(async () => {
  database = process.env.TEST_DATABASE_URL
    ? new PostgresDatabase(process.env.TEST_DATABASE_URL)
    : new MemoryDatabase();
  if (database instanceof PostgresDatabase) await database.migrate();
  server = await createGameServer(config, database);
  token = (await database.guest()).token;
  const other = (await database.guest()).token;
  id = (await database.authenticate(token))!;
  otherId = (await database.authenticate(other))!;
  a = await join(token, "Progression A");
  b = await join(other, "Progression B");
  listen();
  await until(() => !!gameplay && !!pose);
  // Keep fixtures out of combat while validating economy; no production grant API.
  authority().simulation.domain.animals.step = () => {};
}, 30000);
afterAll(async () => {
  await a?.leave();
  await b?.leave();
  await server?.stop();
}, 20000);
it("starts legacy/new characters at skill level one and synchronizes only their own private state", async () => {
  expect(gameplay?.progression?.xp).toEqual({});
  expect(pose?.attributes?.health).toBe(100);
  expect(
    authority().simulation.domain.players.get(otherId)!.progression.level,
  ).toBe(1);
  expect(gameplay?.progression?.receipts).toEqual([]);
});
let completedXP = 0;
it("authorizes testing per connection, grants atomically/retry-safely, and isolates free building from other players", async () => {
  const p = authority().simulation.domain.players.get(id)!;
  expect(
    (await action({ type: "testGrant", item: "wood", quantity: 100 })).ok,
  ).toBe(false);
  expect((await action({ type: "testFreeBuild", enabled: true })).ok).toBe(
    false,
  );
  const authenticate = (key: string) =>
    new Promise<{ ok: boolean }>((resolve) => {
      const off = a.onMessage<{ ok: boolean }>("testToolsAuthResult", (r) => {
        off();
        resolve(r);
      });
      a.send("testToolsAuth", key);
    });
  expect((await authenticate("wrong-key")).ok).toBe(false);
  expect((await authenticate(testAdminKey)).ok).toBe(true);
  const seq = p.actionSeq + 1;
  expect(
    (await action({ type: "testGrant", item: "wood", quantity: 100 }, seq)).ok,
  ).toBe(true);
  expect(
    (await action({ type: "testGrant", item: "wood", quantity: 100 }, seq)).ok,
  ).toBe(true);
  expect(p.inventory.count("wood")).toBe(100);
  expect(p.progression.xpOf("terra:woodcutting")).toBe(0);
  expect((await action({ type: "testFreeBuild", enabled: true })).ok).toBe(
    true,
  );
  expect(p.freeBuild).toBe(true);
  expect(authority().simulation.domain.players.get(otherId)!.freeBuild).toBe(
    false,
  );
  await until(() => gameplay?.testTools?.freeBuild === true);
});
it("awards XP only on completed authoritative crafting and retries cannot duplicate output or XP", async () => {
  await locked(() => {
    authority().simulation.domain.players.get(id)!.inventory.add("fiber", 30);
  });
  const seq = authority().simulation.domain.players.get(id)!.actionSeq + 1;
  expect(
    (await action({ type: "craft", recipe: "fiber-rope", quantity: 1 }, seq))
      .ok,
  ).toBe(true);
  const domain = authority().simulation.domain,
    p = domain.players.get(id)!;
  expect(p.progression.xpOf("terra:crafting")).toBe(0);
  await locked(() => {
    authority().simulation.elapsed += 5;
    p.crafting.update();
  });
  completedXP = p.progression.xpOf("terra:crafting");
  expect(completedXP).toBeGreaterThan(0);
  expect(p.inventory.count("fiber-rope")).toBe(1);
  expect(
    (await action({ type: "craft", recipe: "fiber-rope", quantity: 1 }, seq))
      .ok,
  ).toBe(true);
  expect(p.inventory.count("fiber-rope")).toBe(1);
  expect(p.progression.xpOf("terra:crafting")).toBe(completedXP);
  await until(
    () => gameplay?.progression?.xp["terra:crafting"] === completedXP,
  );
  expect(domain.players.get(otherId)!.progression.xpOf("terra:crafting")).toBe(
    0,
  );
});
it("requires earned points and prerequisites and applies a perk's real server attributes exactly once", async () => {
  expect(
    (await action({ type: "unlockPerk", perk: "terra:survivor" })).ok,
  ).toBe(false);
  await locked(() => {
    const p = authority().simulation.domain.players.get(id)!;
    const state = p.progression.snapshot();
    state.xp["terra:foraging"] = XP_THRESHOLDS[9];
    p.progression.restore(state);
    authority().simulation.domain.refreshAttributes(p);
  });
  const p = authority().simulation.domain.players.get(id)!;
  const before = p.survival.stats.config.maxHealth,
    seq = p.actionSeq + 1;
  expect(
    (await action({ type: "unlockPerk", perk: "terra:survivor" }, seq)).ok,
  ).toBe(true);
  expect(p.survival.stats.config.maxHealth).toBe(before + 5);
  expect(p.progression.rank("terra:survivor")).toBe(1);
  expect(
    (await action({ type: "unlockPerk", perk: "terra:survivor" }, seq)).ok,
  ).toBe(true);
  expect(p.progression.rank("terra:survivor")).toBe(1);
  await until(
    () =>
      gameplay?.progression?.perks["terra:survivor"] === 1 &&
      pose?.attributes?.health === before + 5,
  );
});
it("credits completed station work to its owner even after that character logs out", async () => {
  const sim = authority().simulation;
  const offline = (await database.authenticate(
    (await database.guest()).token,
  ))!;
  await locked(async () => {
    await sim.join(offline, "Station owner");
    const p = sim.domain.players.get(offline)!,
      definition = stationRegistry.get("terra:charcoal-kiln")!,
      slots = stationSlots(definition);
    p.inventory.add(definition.itemId, 1);
    let station = "";
    sim.domain.withPlayer(offline, () => {
      const placed = sim.domain.buildings.place(
        {
          type: definition.id as "terra:charcoal-kiln",
          position: [100, 0, 100],
          yaw: 0,
          grounded: true,
          supportIds: [],
        },
        () => ({ ok: true }),
      );
      expect(placed.ok).toBe(true);
      station = placed.id!;
      const box = sim.domain.buildings.get(station)!.container!;
      box.slots[slots.inputs[0]] = makeItem(box, "wood", 1);
      const fuel = fuelRegistry.get(definition.fuels[0])!;
      box.slots[slots.fuel] = makeItem(box, fuel.itemId, 5);
      const queued = sim.domain.stations.enqueue(station, "make-charcoal", 1);
      expect(queued.ok, queued.error).toBe(true);
    });
    sim.leave(offline);
    sim.elapsed += 20;
    sim.domain.clock.state.realElapsed = sim.elapsed;
    sim.domain.stations.update();
    const restored = sim.domain.resolveProgression(offline)!;
    expect(restored.xpOf("terra:smithing")).toBeGreaterThan(0);
    expect(
      sim.domain.buildings
        .get(station)!
        .container!.slots.some((a) => a?.itemId === "charcoal"),
    ).toBe(true);
    const xp = restored.xpOf("terra:smithing");
    sim.domain.stations.update();
    expect(sim.domain.resolveProgression(offline)!.xpOf("terra:smithing")).toBe(
      xp,
    );
    expect(
      sim.domain.players.get(otherId)!.progression.xpOf("terra:smithing"),
    ).toBe(0);
  });
});
it("retains XP/perks/attributes on reconnect and across a durable server restart", async () => {
  await a.leave();
  await until(() => !authority().simulation.players.has(id));
  gameplay = undefined;
  pose = undefined;
  a = await join(token, "Progression A");
  listen();
  await until(() => gameplay?.progression?.perks["terra:survivor"] === 1);
  expect(currentGameplay()?.testTools).toEqual({
    authorized: false,
    freeBuild: false,
  });
  expect(
    (await action({ type: "testGrant", item: "wood", quantity: 100 })).ok,
  ).toBe(false);
  expect(currentGameplay()?.progression?.xp["terra:crafting"]).toBe(
    completedXP,
  );
  await a.leave();
  await b?.leave();
  b = undefined;
  await server.stop();
  if (database instanceof PostgresDatabase) {
    const pg = new PostgresDatabase(process.env.TEST_DATABASE_URL!);
    await pg.migrate();
    database = pg;
  }
  server = await createGameServer(config, database);
  gameplay = undefined;
  pose = undefined;
  a = await join(token, "Progression A");
  listen();
  await until(
    () => gameplay?.progression?.perks["terra:survivor"] === 1 && !!pose,
  );
  expect(currentGameplay()?.progression?.xp["terra:crafting"]).toBe(
    completedXP,
  );
  expect(currentPose()?.attributes?.health).toBeGreaterThan(100);
}, 30000);
it("preserves the pre-progression world fingerprint while verifying new progression rules in the handshake", async () => {
  expect(await contentManifest(true)).not.toBe(await contentManifest());
  const saved = await database.load(config.WORLD_ID, {
    version: 1,
    config: config.world,
    content: await contentManifest(true),
  });
  expect(saved?.players[id]).toBeDefined();
});
