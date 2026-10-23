import { it, expect } from "vitest";
import { InterestGrid } from "../server/InterestGrid";
import {
  ClientRegionCache,
  type WorldDelta,
} from "../src/network/WorldReplication";
import {
  RegionReplication,
  regionSubscription,
} from "../server/RegionReplication";
import { InterpolationBuffer } from "../src/network/Interpolation";
import {
  idleMove,
  MAX_PENDING_INPUTS,
  type SelfState,
} from "../src/network/Protocol";
import { ClientPrediction } from "../src/network/ClientPrediction";
import { PhysicsWorld } from "../src/physics/PhysicsWorld";
import { PlayerController } from "../src/player/PlayerController";
import RAPIER from "@dimforge/rapier3d-compat";
import { MessageScheduler } from "../src/network/MessageScheduler";
import { defaultConfig } from "../src/world/types";
import { MemoryDatabase } from "../server/Database";
import { serverConfig } from "../server/Config";
import { Simulation } from "../server/Simulation";
import { NetworkPlayer, NetworkWorld } from "../src/network/State";
import { Encoder, Decoder } from "@colyseus/schema";
import { SharedViews } from "../server/SharedViews";
import { AnimalAIController } from "../src/wildlife/AnimalAIController";
import { animalRegistry } from "../src/wildlife/AnimalRegistry";
import { emptyNavigation } from "../src/wildlife/AnimalNavigation";
import { groups, Layers } from "../src/physics/PhysicsWorld";
import { ClientState, type Client } from "@colyseus/core";
const pose = (tick: number, x = 0): SelfState => ({
  x,
  y: 1,
  z: 0,
  yaw: 0,
  pitch: 0,
  tick,
  seq: tick,
  state: "Standing",
  health: 100,
  stamina: 100,
  equipment: "hands",
  name: "test",
  velocityX: 0,
  velocityY: 0,
  velocityZ: 0,
  grounded: true,
  crouching: false,
  swimming: {
    active: false,
    wading: false,
    submerged: false,
    flowX: 0,
    flowZ: 0,
    vy: 0,
  },
  ladderId: null,
  ladderPhase: "align",
  teleport: 1,
});

it("indexes negative spatial cells and retains authoritative entities after AOI exit", () => {
  const grid = new InterestGrid<number>();
  grid.upsert("near", 1, -1, -1);
  grid.upsert("far", 2, 400, 0);
  expect([...grid.query(0, 0, 160).keys()]).toEqual(["near"]);
  grid.upsert("near", 1, 500, 0);
  expect(grid.query(0, 0, 160).size).toBe(0);
  expect(grid.query(500, 0, 160).size).toBe(2);
  grid.retain(new Set(["near"]));
  expect(grid.query(500, 0, 160).size).toBe(1);
});
it("uses distinct AOI enter and leave radii without boundary churn", () => {
  const grid = new InterestGrid();
  grid.upsert("a", {}, 170, 0);
  expect(grid.interest(0, 0, new Set(), 160, 192).size).toBe(0);
  expect(grid.interest(0, 0, new Set(["a"]), 160, 192).size).toBe(1);
  grid.upsert("a", {}, 193, 0);
  expect(grid.interest(0, 0, new Set(["a"]), 160, 192).size).toBe(0);
});
it("rejects stale region deltas, requests a snapshot on a gap and resets on a room epoch", () => {
  const cache = new ClientRegionCache();
  const packet: WorldDelta = {
    epoch: "one",
    reset: true,
    removed: [],
    updates: [
      {
        key: "r:0,0",
        kind: "snapshot",
        revision: 2,
        baseRevision: 0,
        buildings: [],
        removedBuildings: [],
        mutations: [],
      },
    ],
  };
  expect(cache.apply(packet)).toBe(true);
  expect(
    cache.apply({
      ...packet,
      reset: false,
      updates: [
        { ...packet.updates[0], kind: "delta", revision: 4, baseRevision: 3 },
      ],
    }),
  ).toBe(false);
  expect(cache.regions.get("r:0,0")!.revision).toBe(2);
  expect(
    cache.apply({
      ...packet,
      reset: false,
      updates: [
        { ...packet.updates[0], kind: "delta", revision: 3, baseRevision: 2 },
      ],
    }),
  ).toBe(true);
  cache.apply({ ...packet, epoch: "two", updates: [] });
  expect(cache.regions.size).toBe(0);
});
it("interpolates on server tick time despite jitter and bounds extrapolation", () => {
  const b = new InterpolationBuffer(100, 30, 80, 6);
  b.push(pose(30, 0), 1000);
  b.push(pose(33, 0.6), 1130);
  expect(b.sample(1150)!.x).toBeCloseTo(0.3, 1);
  expect(b.sample(10000)!.x).toBeLessThanOrEqual(1.1);
  for (let i = 34; i < 200; i++)
    b.push(pose(i, (i - 30) * 0.02), 1000 + ((i - 30) * 1000) / 30);
  expect(b.size).toBeLessThanOrEqual(32);
});
it("snaps explicit teleports instead of blending through solid space", () => {
  const b = new InterpolationBuffer(100, 30, 80, 6);
  b.push(pose(1), 100);
  b.push({ ...pose(2, 1), teleport: 2 }, 134);
  expect(b.size).toBe(1);
  expect(b.corrections).toBe(1);
  expect(b.sample(134)!.x).toBe(1);
  b.push(pose(1, 999), 150);
  expect(b.size).toBe(1);
});
it("schedules dev delay in FIFO order, bounds queues and cleans delayed work", () => {
  let now = 0;
  const queue = new MessageScheduler(true, () => now, 2),
    seen: number[] = [];
  queue.settings.latencyMs = 100;
  queue.settings.jitterMs = 99;
  queue.schedule(() => seen.push(1));
  queue.schedule(() => seen.push(2));
  expect(() => queue.schedule(() => {})).toThrow(/queue full/);
  now = 300;
  queue.flush();
  expect(seen).toEqual([1, 2]);
  queue.clear();
  expect(queue.size).toBe(0);
  const production = new MessageScheduler(false);
  production.settings.latencyMs = 1000;
  production.schedule(() => seen.push(3));
  expect(seen).toEqual([1, 2, 3]);
});
it("never omits durable messages even when simulated movement loss is 100%", () => {
  const q = new MessageScheduler(true);
  q.settings.inputLossPercent = 100;
  let durable = 0;
  q.schedule(() => durable++, true);
  q.schedule(() => durable++);
  expect(durable).toBe(1);
  expect(q.dropped).toBe(1);
  q.clear();
});
it("bounds prediction history and reconciles authoritative modes and teleports", async () => {
  const physics = await PhysicsWorld.create();
  physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(20, 1, 20).setTranslation(0, -1, 0),
  );
  const player = new PlayerController(physics, {
    hasSupport: () => true,
  } as never);
  player.teleport(0, 0.1, 0);
  physics.world.step();
  const prediction = new ClientPrediction(player, physics, 30);
  try {
    for (let i = 1; i <= MAX_PENDING_INPUTS; i++)
      expect(prediction.predict({ ...idleMove(), seq: i })).toBe(true);
    expect(prediction.predict({ ...idleMove(), seq: 121 })).toBe(false);
    prediction.reconcile({ ...pose(200, 3), seq: 120 });
    expect(prediction.pending).toHaveLength(0);
    expect(player.position.x).toBeCloseTo(3);
    prediction.reconcile({ ...pose(201, 8), seq: 120, teleport: 2 });
    expect(prediction.offset.x).toBe(0);
    expect(player.position.x).toBeCloseTo(8);
    prediction.reset();
    expect(prediction.pending).toHaveLength(0);
  } finally {
    player.dispose();
    physics.dispose();
  }
});
it("shares identical public views and emits removals when a client changes visibility", () => {
  const state = new NetworkWorld(),
    a = new NetworkPlayer(),
    b = new NetworkPlayer();
  a.name = "A";
  b.name = "B";
  state.players.set("a", a);
  state.players.set("b", b);
  const encoder = new Encoder(state),
    decoder = new Decoder(new NetworkWorld()),
    pool = new SharedViews();
  const first = { sessionId: "1", state: ClientState.JOINED } as Client,
    second = { sessionId: "2", state: ClientState.JOINED } as Client;
  const all = new Map([
    ["p:a", a],
    ["p:b", b],
  ]);
  pool.assign(first, all);
  pool.assign(second, all);
  const initial = { offset: 0 };
  encoder.encodeAll(initial);
  decoder.decode(
    encoder.encodeAllView(first.view!, initial.offset, {
      offset: initial.offset,
    }),
  );
  expect(decoder.state.players.size).toBe(2);
  const bootstrap = { offset: 0 };
  encoder.encode(bootstrap);
  encoder.encodeView(first.view!, bootstrap.offset, {
    offset: bootstrap.offset,
  });
  encoder.encodeView(second.view!, bootstrap.offset, {
    offset: bootstrap.offset,
  });
  pool.commit();
  expect(first.view).toBe(second.view);
  expect(pool.size).toBe(1);
  encoder.discardChanges();
  pool.assign(first, new Map([["p:a", a]]));
  const next = { offset: 0 };
  encoder.encode(next);
  decoder.decode(
    encoder.encodeView(first.view!, next.offset, { offset: next.offset }),
  );
  expect(decoder.state.players.has("b")).toBe(false);
  expect(second.view!.has(b)).toBe(true);
  pool.commit();
  pool.assign(first, all);
  const reentry = { offset: 0 };
  encoder.encode(reentry);
  decoder.decode(
    encoder.encodeView(first.view!, reentry.offset, { offset: reentry.offset }),
  );
  pool.commit();
  expect(decoder.state.players.get("b")!.name).toBe("B");
  expect(first.view).toBe(second.view);
  pool.release(first);
  pool.release(second);
  expect(pool.size).toBe(0);
});
it("produces one regional snapshot then deltas, preserves privacy and late re-entry", async () => {
  const sim = await Simulation.create(
    serverConfig({
      WORLD_ID: "unit-region",
      WORLD_SEED: "stage21",
      PORT: "2574",
    }),
    null,
  );
  try {
    const inv = sim.domain.worldInventory;
    inv.add("wood", 2);
    const loot = sim.domain.buildings.createLoot([0, 0, 0], inv.snapshot());
    sim.domain.mutations.set("tree", {
      id: "tree",
      kind: "tree",
      chunkX: 0,
      chunkZ: 0,
      health: 0,
      maxHealth: 120,
      removed: true,
      awarded: 10,
      totalYield: 10,
    });
    const r = new RegionReplication(sim.domain, "epoch"),
      sub = regionSubscription(),
      actor = { controller: { position: { x: 0, y: 1, z: 0 } } } as never;
    r.refresh();
    const first = r.packet(actor, sub);
    expect(
      first.updates.flatMap((r) => r.buildings).find((b) => b.id === loot)!
        .container,
    ).toBeUndefined();
    expect(r.packet(actor, sub).updates).toHaveLength(0);
    sim.domain.buildings.damage(loot, 1); // loot is intentionally indestructible.
    sim.domain.mutations.set("tree", {
      ...sim.domain.mutations.get("tree")!,
      health: 1,
    });
    r.refresh();
    const changed = r.packet(actor, sub);
    expect(changed.updates).toHaveLength(1);
    expect(changed.updates[0].kind).toBe("delta");
    sub.initialized = false;
    expect(
      r
        .packet(actor, sub)
        .updates.some((r) => r.mutations.some((m) => m.id === "tree")),
    ).toBe(true);
  } finally {
    await sim.dispose();
  }
});
it("keeps network tuning outside persisted procedural world metadata", () => {
  const a = serverConfig({ WORLD_SEED: "same", AOI_RADIUS: "160" }),
    b = serverConfig({ WORLD_SEED: "same", AOI_RADIUS: "256" });
  expect(a.world).toEqual(b.world);
  expect(a.world.caveVersion).toBe(0);
  expect(a.TICK_RATE).toBe(30);
  expect(a.PATCH_RATE).toBe(15);
});
it("resolves real server melee hitboxes and blocks the same attack through a wall", async () => {
  const sim = await Simulation.create(
    serverConfig({
      WORLD_ID: "combat-unit",
      WORLD_SEED: "ggagag",
      PORT: "2574",
    }),
    null,
  );
  try {
    const actor = await sim.join("fixture-player", "Fighter"),
      d = sim.domain,
      foot = d.position(actor);
    d.animals.dispose();
    const record = d.wildlife.ensure("fixture:wolf", "wolf", [
      foot[0],
      foot[1],
      foot[2] - 1.3,
    ]);
    const ai = new AnimalAIController(record, animalRegistry.get("wolf")!);
    d.animals.active.set(record.id, {
      id: record.id,
      get position() {
        return record.position;
      },
      record,
      ai,
      navigation: emptyNavigation(),
      collider: null,
      pendingDt: 0,
    });
    actor.input.yaw = 0;
    actor.input.pitch = -0.65;
    const run = () => {
      for (let i = 0; i < 60; i++) {
        sim.elapsed += 1 / 60;
        sim.tick++;
        d.combat.step(1 / 60);
      }
    };
    const initial = record.health;
    expect(d.combat.attack(actor, record.id).ok).toBe(true);
    run();
    expect(record.health).toBeLessThan(initial);
    const after = record.health;
    sim.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(1, 2, 0.12)
        .setTranslation(foot[0], foot[1] + 1, foot[2] - 0.65)
        .setCollisionGroups(groups(Layers.building)),
    );
    sim.physics.world.step();
    expect(d.combat.attack(actor, record.id).ok).toBe(true);
    run();
    expect(record.health).toBe(after);
  } finally {
    await sim.dispose();
  }
});
