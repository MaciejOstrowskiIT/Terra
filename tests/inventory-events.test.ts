import { afterEach, expect, it } from "vitest";
import {
  WorldMutationStore,
  type MutationRepository,
} from "../src/persistence/WorldMutationStore";
import { EventViewBinding } from "../src/ui/react/bridge/EventViewBinding";
import { RemoteProjection } from "../src/network/RemoteProjection";
import type { MultiplayerSession } from "../src/network/MultiplayerSession";
import type { PlayerGameplay } from "../src/network/GameplayState";

const stores: WorldMutationStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.dispose();
});
async function setup() {
  const repository: MutationRepository = {
    load: async () => null,
    save: async () => {},
    delete: async () => {},
    close: () => {},
  };
  const store = new WorldMutationStore(repository, 60000);
  stores.push(store);
  await store.loadSeed("inventory-events");
  return { store, repository };
}

it("ignores unrelated world/survival changes and coalesces a burst of committed inventory changes", async () => {
  const { store } = await setup();
  let refreshes = 0;
  const binding = new EventViewBinding(
    store.subscribeInventory,
    () => refreshes++,
  );
  binding.activate();
  for (let i = 0; i < 100; i++) store.survival.onChange();
  store.buildings.onChange();
  await Promise.resolve();
  expect(binding.metrics.notifications).toBe(0);
  expect(refreshes).toBe(0);
  store.inventory.add("wood", 10);
  store.inventory.add("stone", 10);
  await Promise.resolve();
  expect(binding.metrics.notifications).toBe(2);
  expect(refreshes).toBe(1);
  binding.deactivate();
});

it("drops queued work on close/dispose and avoids duplicating immediate action refreshes", async () => {
  const { store } = await setup();
  let refreshes = 0;
  const binding = new EventViewBinding(
    store.subscribeInventory,
    () => refreshes++,
  );
  binding.activate();
  store.inventory.add("wood", 10);
  binding.consume(); // InventoryUI already rendered the synchronous action.
  await Promise.resolve();
  expect(refreshes).toBe(0);
  store.inventory.add("wood", 1);
  binding.deactivate();
  binding.activate();
  await Promise.resolve();
  expect(refreshes).toBe(0);
  store.inventory.add("wood", 1);
  await Promise.resolve();
  expect(refreshes).toBe(1);
  store.inventory.add("wood", 1);
  binding.deactivate();
  await Promise.resolve();
  expect(refreshes).toBe(1);
  store.inventory.add("wood", 1);
  expect(binding.metrics.notifications).toBe(4);
});

it("publishes crafting completion after atomic outputs and reservation release", async () => {
  const { store } = await setup();
  store.inventory.add("wood", 20);
  store.inventory.add("stone", 20);
  expect(store.crafting.enqueue("stone-axe", 1).ok).toBe(true);
  const observations: number[] = [];
  const binding = new EventViewBinding(store.subscribeInventory, () => {
    expect(store.crafting.jobs).toHaveLength(0);
    expect(
      store.inventory.slots.some((_, slot) => store.inventory.isLocked(slot)),
    ).toBe(false);
    observations.push(store.inventory.count("stone-axe"));
  });
  binding.activate();
  store.survival.state.realElapsed = 100;
  store.crafting.update();
  await Promise.resolve();
  expect(observations).toEqual([1]);
  binding.deactivate();
});

it("notifies on save failure/recovery, death and clean world reload without changing save format", async () => {
  const { store, repository } = await setup();
  let changes = 0;
  const unsubscribe = store.subscribeInventory(() => changes++);
  store.inventory.add("wood", 1);
  repository.save = async () => {
    throw new Error("disk unavailable");
  };
  await expect(store.flush()).rejects.toThrow("disk unavailable");
  const failed = changes;
  repository.save = async () => {};
  await store.flush();
  expect(changes).toBe(failed + 1);
  store.survival.state.dead = true;
  store.survival.onChange();
  expect(changes).toBe(failed + 2);
  const saved = store.snapshot();
  repository.load = async () => saved;
  await store.loadSeed(store.seed);
  expect(changes).toBeGreaterThan(failed + 2);
  expect(store.snapshot().version).toBe(saved.version);
  unsubscribe();
});

it("does not restore identical multiplayer payloads but preserves wear, metadata, reservations and XP", async () => {
  const projection = new RemoteProjection({} as MultiplayerSession);
  const store = projection.store;
  stores.push(store);
  await store.loadSeed("remote-events");
  store.inventory.add("wood", 20);
  store.inventory.add("stone", 20);
  store.inventory.add("stone-axe", 1);
  const payload: PlayerGameplay = {
    inventory: store.inventory.snapshot(),
    crafting: store.crafting.snapshot(),
    survival: store.survival.snapshot(),
    progression: store.progression.snapshot(),
    selectedSlot: 0,
    actionSeq: 0,
    water: { castSequence: 0, catches: 0 },
  };
  projection.player(payload);
  const revisions = () => [
    store.inventory.revision,
    store.crafting.revision,
    store.progression.revision,
  ];
  const before = revisions();
  let events = 0;
  store.subscribeInventory(() => events++);
  for (let i = 0; i < 100; i++) {
    payload.survival.health -= 0.01;
    projection.player(structuredClone(payload));
  }
  expect(revisions()).toEqual(before);
  expect(events).toBe(0);
  const axe = payload.inventory.slots.find((i) => i?.itemId === "stone-axe")!;
  axe.durability = 1;
  axe.metadata = { upgrade: 2 };
  projection.player(payload);
  expect(store.inventory.count("stone-axe")).toBe(1);
  expect(
    store.inventory.slots.find((i) => i?.itemId === "stone-axe")?.durability,
  ).toBe(1);
  expect(events).toBe(1);
  expect(store.crafting.enqueue("stone-axe", 1).ok).toBe(true);
  payload.crafting = store.crafting.snapshot();
  payload.progression!.xp.mining = 200;
  projection.player(payload);
  expect(store.crafting.jobs).toHaveLength(1);
  expect(store.progression.snapshot().xp.mining).toBe(200);
  expect(events).toBeGreaterThan(1);
  // An accidental local read-model mutation must never defeat server recovery.
  store.inventory.add("wood", 7);
  projection.player(payload);
  expect(store.inventory.count("wood")).toBe(20);
});
