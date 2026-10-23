import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { arrowSurvivesShot } from "../src/combat/ArrowRecovery";
import { ProjectileSystem } from "../src/combat/ProjectileSystem";
import type { HitboxSystem, CombatHit } from "../src/combat/HitboxSystem";
import type { DamageEvent } from "../src/combat/CombatTypes";
import {
  WorldMutationStore,
  IndexedDBMutationRepository,
} from "../src/persistence/WorldMutationStore";
import { Simulation } from "../server/Simulation";
import { serverConfig } from "../server/Config";

afterEach(() => vi.restoreAllMocks());

it("destroys exactly 5% of the roll interval, including the boundary", () => {
  expect(arrowSurvivesShot(() => 0)).toBe(false);
  expect(arrowSurvivesShot(() => 0.049999)).toBe(false);
  expect(arrowSurvivesShot(() => 0.05)).toBe(true);
  let survivors = 0;
  for (let i = 0; i < 1000; i++)
    survivors += Number(arrowSurvivesShot(() => i / 1000));
  expect(survivors).toBe(950);
});

it.each([0.01, 0.5])(
  "rolls once per shot and recovers only surviving projectiles (%s)",
  (roll) => {
    const random = vi.spyOn(Math, "random");
    const hit: CombatHit = {
      id: "ground",
      kind: "solid",
      location: "torso",
      point: [0, 0, 1],
      distance: 1,
    };
    const boxes = { trace: vi.fn(() => hit) } as unknown as HitboxSystem;
    const shots = new ProjectileSystem(new THREE.Scene(), boxes);
    const recovered = vi.fn(),
      impact = vi.fn();
    shots.onRecover = recovered;
    shots.onImpact = impact;
    random.mockReturnValue(roll);
    shots.spawn([0, 1, 0], [0, 0, 20], {
      weaponId: "stone-arrow",
    } as DamageEvent);
    random.mockReturnValue(1 - roll);
    shots.step(1 / 60);
    shots.step(1 / 60);
    expect(impact).toHaveBeenCalledTimes(1);
    expect(recovered).toHaveBeenCalledTimes(roll < 0.05 ? 0 : 1);
    if (roll >= 0.05) expect(recovered.mock.calls[0][1]).toBe("stone-arrow");
    expect(shots.count).toBe(0);
    shots.dispose();
  },
);

it("persists recovered ammunition, preserves unique IDs and removes empty pickups", async () => {
  const repo = await IndexedDBMutationRepository.open(
    `arrows-${crypto.randomUUID()}`,
  );
  const store = new WorldMutationStore(repo, 60000);
  try {
    await store.loadSeed("arrows");
    store.inventory.add("wooden-arrow", 1);
    const original = store.inventory.slots.find(Boolean)!.uid;
    const id = store.buildings.createItemLoot(
      [1, 2, 3],
      "stone-arrow",
      1,
      [0, -1, 0],
    );
    expect(store.buildings.get(id)!.container!.slots[0]!.uid).not.toBe(
      original,
    );
    await store.flush();
    await store.loadSeed("arrows");
    expect(store.buildings.get(id)!.container!.slots[0]!.itemId).toBe(
      "stone-arrow",
    );
    expect(store.buildings.quickTransfer(id, "container", 0).ok).toBe(true);
    expect(store.inventory.count("stone-arrow")).toBe(1);
    expect(store.buildings.get(id)).toBeUndefined();
    await store.flush();
    await store.loadSeed("arrows");
    expect(store.inventory.count("stone-arrow")).toBe(1);
    expect(store.buildings.get(id)).toBeUndefined();
  } finally {
    store.dispose();
  }
});

it("server consumes ammunition and creates one authoritative pickup on impact", async () => {
  const sim = await Simulation.create(
    serverConfig({ WORLD_SEED: "arrows", WORLD_ID: "arrow-test" }),
    null,
  );
  try {
    const actor = await sim.join("archer", "Archer"),
      p = sim.domain.players.get(actor.id)!;
    p.inventory.add("wooden-bow", 1);
    const bow = p.inventory.slots.findIndex((a) => a?.itemId === "wooden-bow");
    expect(p.inventory.move(bow, 30).ok).toBe(true);
    p.inventory.add("stone-arrow", 2);
    for (const roll of [0.5, 0.01]) {
      vi.spyOn(Math, "random").mockReturnValue(roll);
      sim.elapsed = p.nextAttack + 1;
      expect(sim.domain.combat.attack(actor).ok).toBe(true);
      sim.elapsed = p.nextAttack;
      sim.domain.combat.step(0);
      const shot = sim.domain.combat.projectiles[0];
      expect(shot).toBeDefined();
      shot.position = {
        x: actor.controller.position.x,
        y: actor.controller.position.y + 5,
        z: actor.controller.position.z,
      };
      shot.velocity = { x: 0, y: -100, z: 0 };
      sim.domain.combat.step(0.2);
      expect(sim.domain.combat.projectiles).toHaveLength(0);
    }
    const loot = [...sim.domain.buildings.pieces.values()].filter(
      (b) => b.type === "loot-bag",
    );
    expect(loot).toHaveLength(1);
    expect(loot[0].container!.slots[0]!.itemId).toBe("stone-arrow");
    expect(loot[0].arrowPickup?.direction).toEqual([0, -1, 0]);
    expect(p.inventory.count("stone-arrow")).toBe(0);
    expect(
      sim.domain.command(actor, {
        type: "quickContainer",
        target: loot[0].id,
        from: "container",
        source: 0,
      }).ok,
    ).toBe(true);
    expect(p.inventory.count("stone-arrow")).toBe(1);
    expect(
      sim.domain.command(actor, {
        type: "quickContainer",
        target: loot[0].id,
        from: "container",
        source: 0,
      }).ok,
    ).toBe(false);
    expect(p.inventory.count("stone-arrow")).toBe(1);
  } finally {
    await sim.dispose();
  }
}, 30000);
