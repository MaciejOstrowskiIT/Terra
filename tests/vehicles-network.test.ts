import { afterAll, beforeAll, expect, it } from "vitest";
import { Client, type Room } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import { randomUUID } from "node:crypto";
import { createGameServer } from "../server/Server";
import { MemoryDatabase, PostgresDatabase } from "../server/Database";
import { serverConfig } from "../server/Config";
import type { GameRoom } from "../server/GameRoom";
import { NetworkWorld } from "../src/network/State";
import {
  PROTOCOL_VERSION,
  SIMULATION_REVISION,
  idleMove,
  type GameCommand,
  type ActionResult,
  type SelfState,
} from "../src/network/Protocol";
import type { VehicleSnapshot } from "../src/vehicles/VehicleStore";

const base = "http://127.0.0.1:2583";
let game: Awaited<ReturnType<typeof createGameServer>>;
let database: MemoryDatabase | PostgresDatabase;
let config: ReturnType<typeof serverConfig>;
let tokenB: string;
let a: Room<unknown, NetworkWorld>,
  b: Room<unknown, NetworkWorld>,
  tokenA: string,
  vehicleId: string,
  aId: string,
  bId: string;
let selfA: SelfState,
  selfB: SelfState,
  seenA: VehicleSnapshot,
  seenB: VehicleSnapshot;
const authority = () => matchMaker.getLocalRoomById(game.roomId) as GameRoom;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(predicate: () => boolean) {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > 10000) throw Error("Vehicle network timeout");
    await sleep(20);
  }
}
async function join(token: string, name: string) {
  const room = await new Client(base).joinById<NetworkWorld>(
    game.roomId,
    {
      protocol: PROTOCOL_VERSION,
      revision: SIMULATION_REVISION,
      content: game.content,
      token,
      name,
    },
    NetworkWorld,
  );
  room.onMessage("*", () => {});
  return room;
}
async function command(
  client: Room<unknown, NetworkWorld>,
  id: string,
  value: GameCommand,
  sequence?: number,
): Promise<ActionResult> {
  const seq =
    sequence ?? authority().simulation.domain.players.get(id)!.actionSeq + 1;
  return new Promise((resolve) => {
    const off = client.onMessage<ActionResult>("actionResult", (result) => {
      if (result.seq === seq) {
        off();
        resolve(result);
      }
    });
    client.send("action", { seq, command: value });
  });
}
beforeAll(async () => {
  const db = (database = process.env.TEST_DATABASE_URL
    ? new PostgresDatabase(process.env.TEST_DATABASE_URL)
    : new MemoryDatabase());
  if (db instanceof PostgresDatabase) await db.migrate();
  config = serverConfig({
    PORT: "2583",
    WORLD_SEED: "vehicles-net",
    WORLD_ID: `vehicles-${randomUUID()}`,
  });
  // Flat submerged terrain fixture uses the actual worker and WaterVolume queries.
  Object.assign(config.world, {
    generatorVersion: 1,
    amplitude: 0,
    seaLevel: 2,
    vegetationDensity: 0,
    resolution: 8,
  });
  game = await createGameServer(config, db);
  tokenA = (await (await fetch(`${base}/guest`, { method: "POST" })).json())
    .token;
  tokenB = (await (await fetch(`${base}/guest`, { method: "POST" })).json())
    .token;
  [a, b] = await Promise.all([
    join(tokenA, "Driver"),
    join(tokenB, "Passenger"),
  ]);
  a.onMessage<SelfState>("self", (s) => {
    selfA = s;
  });
  b.onMessage<SelfState>("self", (s) => {
    selfB = s;
  });
  a.onMessage<VehicleSnapshot>("vehicles", (s) => {
    seenA = s;
  });
  b.onMessage<VehicleSnapshot>("vehicles", (s) => {
    seenB = s;
  });
  await until(() => !!selfA && !!selfB);
  aId = [...a.state.players].find(([, p]) => p.name === "Driver")![0];
  bId = [...b.state.players].find(([, p]) => p.name === "Passenger")![0];
  const sim = authority().simulation;
  sim.players.get(aId)!.controller.teleport(10, 2, 10);
  sim.players.get(bId)!.controller.teleport(12, 2, 10);
  sim.domain.players.get(aId)!.inventory.add("wooden-boat", 1);
}, 30000);
afterAll(async () => {
  await a?.leave();
  await b?.leave();
  await game?.stop();
}, 20000);

it("places one authoritative boat and synchronizes two exclusive seats", async () => {
  const placed = await command(a, aId, {
    type: "build",
    building: "wooden-boat",
    position: [10, 2, 8],
    yaw: 0,
  });
  expect(placed.ok, placed.error).toBe(true);
  vehicleId = [...authority().simulation.domain.vehicles.records.keys()][0];
  expect(vehicleId).toBeTruthy();
  expect(
    (await command(a, aId, { type: "vehicleEnter", vehicle: vehicleId })).ok,
  ).toBe(true);
  expect(
    (await command(b, bId, { type: "vehicleEnter", vehicle: vehicleId })).ok,
  ).toBe(true);
  await until(
    () =>
      selfA.vehicle?.id === vehicleId &&
      selfB.vehicle?.id === vehicleId &&
      seenB?.seats.length === 2,
  );
  expect(selfA.vehicle?.seat).toBe(0);
  expect(selfB.vehicle?.seat).toBe(1);
  expect(seenA.records[0].owner).toBe(aId);
  expect(
    authority()
      .simulation.domain.players.get(aId)!
      .inventory.count("wooden-boat"),
  ).toBe(0);
});
it("only the driver controls movement, synchronizes passengers and persists the world", async () => {
  const sim = authority().simulation;
  const start = sim.domain.vehicles.records.get(vehicleId)!.position[2];
  let seqB = selfB.seq;
  for (let i = 0; i < 12; i++) {
    b.send("input", { ...idleMove(), seq: ++seqB, z: -1 });
    await sleep(35);
  }
  expect(
    Math.abs(sim.domain.vehicles.records.get(vehicleId)!.position[2] - start),
  ).toBeLessThan(0.1);
  let seq = selfA.seq;
  for (let i = 0; i < 35; i++) {
    a.send("input", { ...idleMove(), seq: ++seq, z: -1, x: 0.2 });
    await sleep(35);
  }
  await until(() => selfA.seq >= seq);
  const boat = sim.domain.vehicles.records.get(vehicleId)!;
  expect(boat.position[2]).toBeLessThan(start - 0.3);
  expect(boat.yaw).toBeLessThan(-0.1);
  expect(Math.hypot(selfA.x - selfB.x, selfA.z - selfB.z)).toBeLessThan(2);
  await until(
    () => Math.abs(seenB.records[0].position[2] - boat.position[2]) < 0.5,
  );
  const saved = sim.snapshot();
  expect(
    (saved.world as { vehicles: VehicleSnapshot }).vehicles.records[0].id,
  ).toBe(vehicleId);
  expect((await command(a, aId, { type: "attack" })).ok).toBe(false);
});
it("releases driver ownership on disconnect and a rejoined identity cannot duplicate the boat", async () => {
  await a.leave();
  await until(() => !authority().simulation.players.has(aId));
  expect(
    [...authority().simulation.vehicles.riders.values()].filter(
      (r) => r.seat === 0,
    ),
  ).toHaveLength(0);
  expect(authority().simulation.vehicles.riders.get(bId)?.seat).toBe(1);
  a = await join(tokenA, "Driver again");
  a.onMessage<SelfState>("self", (s) => {
    selfA = s;
  });
  await until(() => authority().simulation.players.has(aId));
  expect(authority().simulation.domain.vehicles.records.size).toBe(1);
  expect(
    (
      await command(a, aId, {
        type: "build",
        building: "wooden-boat",
        position: [10, 2, 8],
        yaw: 0,
      })
    ).ok,
  ).toBe(false);
  const restored = authority().simulation.domain.snapshotWorld();
  authority().simulation.domain.restoreWorld(restored);
  expect(authority().simulation.domain.vehicles.records.size).toBe(1);
});

it("recovers the same vehicle and ownership after a full server/database reconnect", async () => {
  const before = structuredClone(
    authority().simulation.domain.vehicles.records.get(vehicleId)!,
  );
  await a.leave();
  await b.leave();
  await game.stop();
  if (process.env.TEST_DATABASE_URL)
    database = new PostgresDatabase(process.env.TEST_DATABASE_URL);
  game = await createGameServer(config, database);
  const recovered =
    authority().simulation.domain.vehicles.records.get(vehicleId)!;
  expect(recovered.owner).toBe(aId);
  expect(recovered.health).toBe(before.health);
  expect(
    Math.hypot(...recovered.position.map((n, i) => n - before.position[i])),
  ).toBeLessThan(0.5);
  expect(authority().simulation.vehicles.riders.size).toBe(0);
  [a, b] = await Promise.all([
    join(tokenA, "Restarted Driver"),
    join(tokenB, "Restarted Passenger"),
  ]);
  expect(authority().simulation.domain.vehicles.records.size).toBe(1);
}, 20000);

it("packs only the owner's empty vehicle and makes retries inventory-safe", async () => {
  a.onMessage<VehicleSnapshot>("vehicles", (snapshot) => {
    seenA = snapshot;
  });
  b.onMessage<VehicleSnapshot>("vehicles", (snapshot) => {
    seenB = snapshot;
  });
  const sim = authority().simulation;
  const vehicle = sim.domain.vehicles.records.get(vehicleId)!;
  vehicle.velocity = [0, 0, 0];
  vehicle.health = 123;
  for (const id of [aId, bId])
    sim.players
      .get(id)!
      .controller.teleport(
        vehicle.position[0] + 2,
        vehicle.position[1],
        vehicle.position[2],
      );
  sim.physics.world.step();
  expect(
    (await command(b, bId, { type: "vehiclePickup", vehicle: vehicleId })).ok,
  ).toBe(false);
  const request = { type: "vehiclePickup", vehicle: vehicleId } as const;
  const result = await command(a, aId, request);
  expect(result.ok, result.error).toBe(true);
  expect((await command(a, aId, request, result.seq)).ok).toBe(true);
  expect((await command(a, aId, request)).ok).toBe(false);
  const inventory = sim.domain.players.get(aId)!.inventory;
  expect(inventory.count("wooden-boat")).toBe(1);
  expect(
    inventory.slots.find((item) => item?.itemId === "wooden-boat")?.metadata
      ?.vehicleHealth,
  ).toBe(123);
  expect(sim.domain.vehicles.records.size).toBe(0);
  await until(() => seenA.records.length === 0 && seenB.records.length === 0);
});
