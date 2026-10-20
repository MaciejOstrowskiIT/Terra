import { defaultConfig as worldDefaults } from "../src/world/types";
import "fake-indexeddb/auto";
import { describe, it, expect } from "vitest";
import {
  InventoryService,
  CURSOR_SLOT,
  emptyInventory,
  makeItem,
  readInventory,
} from "../src/inventory/InventoryService";
import { CraftingService } from "../src/crafting/CraftingService";
import {
  IndexedDBMutationRepository,
  WorldMutationStore,
  readSave,
  SAVE_VERSION,
} from "../src/persistence/WorldMutationStore";
import { itemRegistry, ITEMS } from "../src/items/ItemRegistry";
import { EquipmentService } from "../src/equipment/EquipmentService";
import { applyResourceHit } from "../src/resources/HarvestingRules";
import { resourceId } from "../src/resources/ResourceIdentity";
import { recipeRegistry } from "../src/crafting/RecipeRegistry";
import { seededRandom } from "../src/utils/SeededRandom";
const defaultConfig = { ...worldDefaults, generatorVersion: 1 as const };
const fullInventory = () => {
  const inventory = new InventoryService();
  const state = emptyInventory();
  for (let i = 0; i < 36; i++) state.slots[i] = makeItem(state, "stone-axe", 1);
  inventory.restore(state);
  return inventory;
};
const setup = () => {
  const inventory = new InventoryService();
  inventory.add("wood", 100);
  inventory.add("stone", 100);
  inventory.add("fiber", 50);
  return { inventory, crafting: new CraftingService(inventory) };
};
describe("atomic inventory operations", () => {
  it("conserves quantities and unique IDs across 2000 mixed move/split/quick actions", () => {
    const inv = new InventoryService(),
      random = seededRandom("inventory-stress");
    inv.add("wood", 1000);
    inv.add("stone", 500);
    inv.add("stone-axe", 3);
    for (let i = 0; i < 2000; i++) {
      const from = Math.floor(random() * 37),
        to = Math.floor(random() * 37);
      if (i % 3 === 0) inv.quickTransfer(from);
      else if (i % 3 === 1) inv.split(from, to);
      else inv.move(from, to, random() > 0.5 ? 1 : undefined);
      expect(inv.count("wood")).toBe(1000);
      expect(inv.count("stone")).toBe(500);
      expect(inv.count("stone-axe")).toBe(3);
      const items = inv.slots.filter(Boolean);
      expect(new Set(items.map((a) => a!.uid)).size).toBe(items.length);
    }
  });
  it("adds to empty inventory and splits by per-item maximum stack", () => {
    const inv = new InventoryService();
    expect(inv.add("wood", 450).ok).toBe(true);
    expect(inv.slots.slice(0, 3).map((a) => a?.quantity)).toEqual([
      200, 200, 50,
    ]);
    expect(inv.count("wood")).toBe(450);
  });
  it("merges existing stacks before taking new slots", () => {
    const inv = new InventoryService();
    inv.add("stone", 70);
    inv.add("stone", 50);
    expect(inv.get(0)?.quantity).toBe(100);
    expect(inv.get(1)?.quantity).toBe(20);
  });
  it("rejects full inventory additions atomically", () => {
    const inv = fullInventory(),
      before = inv.snapshot();
    expect(inv.add("wood", 1).ok).toBe(false);
    expect(inv.snapshot()).toEqual(before);
  });
  it.each([0, -1, 1.5, NaN, Infinity])(
    "rejects invalid quantity %s without changing state",
    (q) => {
      const inv = new InventoryService();
      inv.add("wood", 10);
      const before = inv.snapshot();
      expect(inv.add("wood", q).ok).toBe(false);
      expect(inv.move(0, 1, q).ok).toBe(false);
      expect(inv.snapshot()).toEqual(before);
    },
  );
  it("moves and swaps actual instances, retaining durability and metadata", () => {
    const inv = new InventoryService(),
      state = emptyInventory();
    state.slots[0] = {
      ...makeItem(state, "stone-axe", 1),
      durability: 23,
      metadata: { maker: "test", grade: 2 },
    };
    state.slots[1] = makeItem(state, "stone", 50);
    inv.restore(state);
    const tool = inv.get(0);
    expect(inv.move(0, 1).ok).toBe(true);
    expect(inv.get(1)).toEqual(tool);
    expect(inv.get(0)?.quantity).toBe(50);
  });
  it("splits, transfers one and merges only what fits without losing the remainder", () => {
    const inv = new InventoryService();
    inv.add("stone", 99);
    expect(inv.split(0, CURSOR_SLOT, 40).ok).toBe(true);
    expect(inv.get(0)?.quantity).toBe(59);
    expect(inv.move(CURSOR_SLOT, 1, 1).ok).toBe(true);
    expect(inv.move(CURSOR_SLOT, 0).ok).toBe(true);
    expect(inv.count("stone")).toBe(99);
    expect(inv.get(0)?.quantity).toBe(98);
    expect(inv.get(1)?.quantity).toBe(1);
    expect(inv.get(CURSOR_SLOT)).toBeNull();
    inv.add("stone", 100);
    expect(inv.move(1, 0).ok).toBe(false);
    expect(inv.count("stone")).toBe(199);
  });
  it("partially merges stacks and leaves overflow in the source", () => {
    const inv = new InventoryService();
    inv.add("wood", 300);
    expect(inv.move(0, 1).ok).toBe(true);
    expect(inv.get(0)?.quantity).toBe(100);
    expect(inv.get(1)?.quantity).toBe(200);
    expect(inv.count("wood")).toBe(300);
  });
  it("quick-transfers between inventory and hotbar", () => {
    const inv = new InventoryService();
    inv.add("wood", 15);
    const uid = inv.get(0)!.uid;
    expect(inv.quickTransfer(0, uid).ok).toBe(true);
    expect(inv.get(30)?.uid).toBe(uid);
    expect(inv.quickTransfer(30, uid).ok).toBe(true);
    expect(inv.get(0)?.quantity).toBe(15);
  });
  it("rejects a repeated stale drag operation and never duplicates items", () => {
    const inv = new InventoryService();
    inv.add("stone-axe", 1);
    const uid = inv.get(0)!.uid;
    const results = [
      inv.move(0, 30, undefined, uid),
      inv.move(0, 31, undefined, uid),
    ];
    expect(results.map((r) => r.ok)).toEqual([true, false]);
    expect(inv.count("stone-axe")).toBe(1);
  });
  it("serializes repeated cursor actions without duplication", () => {
    const inv = new InventoryService();
    inv.add("wood", 100);
    inv.move(0, CURSOR_SLOT);
    inv.move(CURSOR_SLOT, 1, 1);
    inv.move(CURSOR_SLOT, 1, 1);
    expect(inv.get(1)?.quantity).toBe(2);
    expect(inv.get(CURSOR_SLOT)?.quantity).toBe(98);
    expect(inv.returnCursor(0).ok).toBe(true);
    expect(inv.count("wood")).toBe(100);
  });
  it("preserves a carried item through save sanitization", () => {
    const inv = new InventoryService();
    inv.add("stone-pickaxe", 1);
    inv.move(0, CURSOR_SLOT);
    const restored = new InventoryService();
    restored.restore(readInventory(inv.snapshot()));
    expect(restored.get(CURSOR_SLOT)).toEqual(inv.get(CURSOR_SLOT));
    expect(restored.returnCursor().ok).toBe(true);
  });
  it("rejects invalid saved quantities, unknown items and duplicate instance IDs", () => {
    const state = emptyInventory();
    state.slots[0] = makeItem(state, "wood", 20);
    state.slots[1] = { ...state.slots[0]! };
    state.slots[2] = { uid: "i500", itemId: "unknown", quantity: 1 };
    state.slots[3] = { uid: "i501", itemId: "wood", quantity: -1 };
    state.slots[4] = {
      uid: "i502",
      itemId: "stone-axe",
      quantity: 1,
      durability: 0,
    };
    const safe = readInventory(state);
    expect(safe.slots.filter(Boolean)).toHaveLength(1);
    expect(safe.nextId).toBeGreaterThan(1);
  });
  it("drops only the confirmed instance and requested amount", () => {
    const inv = new InventoryService();
    inv.add("wood", 20);
    const uid = inv.get(0)!.uid;
    expect(inv.drop(0, 5, uid).ok).toBe(true);
    expect(inv.count("wood")).toBe(15);
    expect(inv.drop(0, 5, "stale").ok).toBe(false);
    expect(inv.count("wood")).toBe(15);
  });
  it("keeps durability tools non-stackable", () => {
    const inv = new InventoryService();
    inv.add("stone-axe", 2);
    expect(inv.get(0)?.quantity).toBe(1);
    expect(inv.get(1)?.quantity).toBe(1);
    expect(inv.get(0)?.uid).not.toBe(inv.get(1)?.uid);
    expect(itemRegistry.get("stone-axe")?.maxStack).toBe(1);
  });
});
describe("reserved and timed crafting", () => {
  it("merges outputs into an existing stack before using freed ingredient slots", () => {
    const inventory = new InventoryService();
    inventory.add("wood", 20);
    inventory.add("wooden-storage-box", 1);
    const crafting = new CraftingService(inventory);
    expect(crafting.enqueue("wooden-storage-box", 1, 0).ok).toBe(true);
    expect(crafting.jobs[0].outputs[0].slot).toBe(1);
    crafting.update(5000);
    expect(inventory.get(0)).toBeNull();
    expect(inventory.get(1)?.quantity).toBe(2);
  });
  it.each([
    "stone-axe",
    "stone-pickaxe",
    "wooden-club",
    "campfire",
    "wooden-storage-box",
    "fiber-rope",
  ])("crafts the configured %s recipe with exact costs", (id) => {
    const { inventory, crafting } = setup(),
      recipe = recipeRegistry.get(id)!;
    const counts = Object.fromEntries(
      recipe.ingredients.map((i) => [i.itemId, inventory.count(i.itemId)]),
    );
    expect(crafting.enqueue(id, 1, 0).ok).toBe(true);
    crafting.update(recipe.craftTime * 1000);
    expect(inventory.count(recipe.output.itemId)).toBe(recipe.output.quantity);
    for (const ingredient of recipe.ingredients)
      expect(inventory.count(ingredient.itemId)).toBe(
        counts[ingredient.itemId] - ingredient.quantity,
      );
  });
  it("reserves ingredients on enqueue and consumes/produces atomically on completion", () => {
    const { inventory: inv, crafting: c } = setup();
    expect(c.enqueue("stone-axe", 1, 1000).ok).toBe(true);
    expect(inv.count("wood")).toBe(100);
    expect(c.available("wood")).toBe(95);
    expect(inv.move(0, 10).ok).toBe(false);
    c.update(3999);
    expect(inv.count("stone-axe")).toBe(0);
    c.update(4000);
    expect(inv.count("wood")).toBe(95);
    expect(inv.count("stone")).toBe(95);
    expect(inv.count("stone-axe")).toBe(1);
    expect(c.jobs).toHaveLength(0);
    c.update(5000);
    expect(inv.count("stone-axe")).toBe(1);
  });
  it("rejects missing ingredients without altering inventory or queue", () => {
    const inv = new InventoryService(),
      c = new CraftingService(inv),
      before = inv.snapshot();
    expect(c.enqueue("stone-axe", 1, 0).ok).toBe(false);
    expect(inv.snapshot()).toEqual(before);
    expect(c.jobs).toHaveLength(0);
  });
  it("checks output capacity before reserving inputs", () => {
    const inv = fullInventory(),
      s = inv.snapshot();
    s.slots[0] = makeItem(s, "wood", 100);
    s.slots[1] = makeItem(s, "stone", 100);
    inv.restore(s);
    const c = new CraftingService(inv),
      before = inv.snapshot();
    expect(c.enqueue("stone-axe", 1, 0)).toMatchObject({
      ok: false,
      error: expect.stringContaining("full"),
    });
    expect(inv.snapshot()).toEqual(before);
    expect(c.jobs).toHaveLength(0);
  });
  it("can use an ingredient slot which the craft consumes completely", () => {
    const inv = fullInventory(),
      s = inv.snapshot();
    s.slots[0] = makeItem(s, "wood", 5);
    s.slots[1] = makeItem(s, "stone", 5);
    inv.restore(s);
    const c = new CraftingService(inv);
    expect(c.enqueue("stone-axe", 1, 0).ok).toBe(true);
    c.update(3000);
    expect(inv.count("wood")).toBe(0);
    expect(inv.count("stone")).toBe(0);
    expect(inv.count("stone-axe")).toBe(35);
  });
  it("prevents ordinary additions or movement into reserved output space", () => {
    const inv = fullInventory(),
      s = inv.snapshot();
    s.slots[0] = makeItem(s, "wood", 100);
    s.slots[1] = makeItem(s, "stone", 100);
    s.slots[2] = null;
    inv.restore(s);
    const c = new CraftingService(inv);
    c.enqueue("stone-axe", 1, 0);
    expect(inv.add("fiber", 1).ok).toBe(false);
    expect(inv.move(3, 2).ok).toBe(false);
    c.update(3000);
    expect(inv.get(2)?.itemId).toBe("stone-axe");
  });
  it("supports multiple quantities with exact costs and output instances", () => {
    const { inventory: inv, crafting: c } = setup();
    expect(c.enqueue("stone-pickaxe", 3, 0).ok).toBe(true);
    c.update(12000);
    expect(inv.count("wood")).toBe(85);
    expect(inv.count("stone")).toBe(76);
    expect(inv.count("stone-pickaxe")).toBe(3);
    expect(
      inv.slots
        .filter((a) => a?.itemId === "stone-pickaxe")
        .every((a) => a?.durability === 100),
    ).toBe(true);
  });
  it("cancels only pending reservations, never refunds a completed craft", () => {
    const { inventory: inv, crafting: c } = setup();
    c.enqueue("stone-axe", 1, 0);
    const id = c.jobs[0].id;
    expect(c.cancel(id, 1000).ok).toBe(true);
    expect(inv.count("wood")).toBe(100);
    expect(inv.count("stone-axe")).toBe(0);
    expect(c.available("wood")).toBe(100);
    c.enqueue("stone-axe", 1, 2000);
    const completed = c.jobs[0].id;
    c.update(5000);
    expect(c.cancel(completed, 6000).ok).toBe(false);
    expect(inv.count("wood")).toBe(95);
  });
  it("protects shared ingredient stacks against overspending queued jobs", () => {
    const { inventory: inv, crafting: c } = setup();
    expect(c.enqueue("wooden-club", 10, 0).ok).toBe(true);
    expect(c.enqueue("wooden-club", 3, 0).ok).toBe(false);
    expect(c.enqueue("stone-axe", 1, 0).ok).toBe(true);
    c.update(23000);
    expect(inv.count("wood")).toBe(15);
    expect(inv.count("wooden-club")).toBe(10);
    expect(inv.count("stone-axe")).toBe(1);
  });
  it("restores valid reservations even after unrelated inventory changes and a held cursor", () => {
    const { inventory: inv, crafting: c } = setup();
    c.enqueue("stone-axe", 1, 1000);
    inv.add("wooden-club", 1);
    const index = inv.slots.findIndex((a) => a?.itemId === "wooden-club");
    inv.move(index, CURSOR_SLOT);
    const fresh = new InventoryService();
    fresh.restore(readInventory(inv.snapshot()));
    const restored = new CraftingService(fresh);
    restored.restore(c.snapshot());
    expect(restored.jobs).toHaveLength(1);
    restored.update(4000);
    expect(fresh.count("stone-axe")).toBe(1);
    expect(fresh.get(CURSOR_SLOT)?.itemId).toBe("wooden-club");
  });
  it("finishes overdue serial jobs once after reload", () => {
    const { inventory: inv, crafting: c } = setup();
    c.enqueue("stone-axe", 1, 1000);
    c.enqueue("fiber-rope", 2, 1000);
    const restoredInv = new InventoryService();
    restoredInv.restore(readInventory(inv.snapshot()));
    const restored = new CraftingService(restoredInv);
    restored.restore(c.snapshot());
    restored.update(100000);
    restored.update(100001);
    expect(restoredInv.count("stone-axe")).toBe(1);
    expect(restoredInv.count("fiber-rope")).toBe(2);
    expect(restoredInv.count("fiber")).toBe(40);
    expect(restored.jobs).toHaveLength(0);
  });
  it("rejects corrupt queue jobs without minting refunds or outputs", () => {
    const { inventory: inv, crafting: c } = setup();
    c.enqueue("stone-axe", 1, 0);
    const raw = c.snapshot();
    raw.jobs[0].inputs[0].quantity = 0;
    const restored = new CraftingService(inv);
    restored.restore(raw);
    restored.update(10000);
    expect(restored.jobs).toHaveLength(0);
    expect(inv.count("wood")).toBe(100);
    expect(inv.count("stone-axe")).toBe(0);
  });
});
describe("save migration and equipment integration", () => {
  it("migrates Stage 3 counters once, retains tools and saves only the new source of truth", async () => {
    const repo = await IndexedDBMutationRepository.open("stage4-migration");
    const legacy = {
      version: 1,
      seed: "migration",
      resources: { wood: 253, stone: 24 },
      selectedSlot: 2,
      loadout: ["hands", "stone-axe", "stone-pickaxe", "wood", "stone", null],
      mutations: [],
    };
    await (
      repo as unknown as {
        save(value: unknown): Promise<void>;
      }
    ).save(legacy);
    const store = new WorldMutationStore(repo, 60000);
    await store.loadSeed("migration", defaultConfig);
    expect(store.inventory.count("wood")).toBe(253);
    expect(store.inventory.count("stone")).toBe(24);
    expect(store.inventory.get(31)?.durability).toBe(80);
    expect(store.selectedSlot).toBe(2);
    const saved = await repo.load("migration");
    expect(saved).toHaveProperty("version", SAVE_VERSION);
    expect(saved).not.toHaveProperty("resources");
    await store.loadSeed("migration", defaultConfig);
    expect(store.inventory.count("wood")).toBe(253);
    await store.flush();
    store.dispose();
  });
  it("preserves oversized legacy supplies in an explicit recoverable reserve", () => {
    const data = readSave(
      {
        version: 1,
        seed: "huge",
        resources: { wood: 1000000, stone: 24 },
        loadout: [],
        mutations: [],
      },
      "huge",
    ).data;
    const inv = new InventoryService();
    inv.restore(data.inventory);
    expect(inv.count("wood") + (inv.recovery.wood ?? 0)).toBe(1000000);
    expect(inv.count("stone") + (inv.recovery.stone ?? 0)).toBe(24);
    const a = inv.get(0)!;
    inv.drop(0, a.quantity, a.uid);
    inv.recover();
    expect(inv.count("wood") + (inv.recovery.wood ?? 0)).toBe(
      1000000 - a.quantity,
    );
  });
  it("persists an active queue in IndexedDB, completes once after reload, and isolates seeds", async () => {
    const repo = await IndexedDBMutationRepository.open("stage4-queue"),
      store = new WorldMutationStore(repo, 60000);
    await store.loadSeed("queue", defaultConfig);
    store.inventory.add("wood", 30);
    store.inventory.add("stone", 20);
    store.crafting.enqueue("stone-axe", 1, Date.now() - 1000);
    await store.flush();
    await store.loadSeed("other", defaultConfig);
    expect(store.inventory.count("wood")).toBe(0);
    await store.loadSeed("queue", defaultConfig);
    expect(store.crafting.jobs).toHaveLength(1);
    store.crafting.update(Date.now() + 10000);
    await store.flush();
    await store.loadSeed("queue", defaultConfig);
    expect(store.inventory.count("stone-axe")).toBe(1);
    expect(store.inventory.count("wood")).toBe(25);
    expect(store.crafting.jobs).toHaveLength(0);
    store.dispose();
  });
  it("switches equipment immediately, applies wear on successful hits and removes broken tools", async () => {
    const repo = await IndexedDBMutationRepository.open("stage4-equipment"),
      store = new WorldMutationStore(repo, 60000);
    await store.loadSeed("gear", defaultConfig);
    store.grantDeveloperLoadout();
    const equipment = new EquipmentService(store);
    expect(equipment.definition.id).toBe("hands");
    store.selectSlot(1);
    expect(equipment.definition.id).toBe("stone-axe");
    const state = store.inventory.snapshot();
    state.slots[31]!.durability = 1;
    store.inventory.restore(state);
    const target = {
      id: resourceId("gear", "tree", 0, 0, 1),
      kind: "tree" as const,
      chunkX: 0,
      chunkZ: 0,
    };
    const result = applyResourceHit(target, undefined, equipment.definition)!;
    expect(result.damage).toBe(40);
    expect(
      store.commitHit(
        result.mutation,
        result.material,
        result.reward,
        equipment.toolUid,
      ),
    ).toBe(true);
    expect(store.inventory.get(31)).toBeNull();
    expect(equipment.definition.id).toBe("hands");
    expect(store.resources.wood).toBe(10);
    store.selectSlot(2);
    expect(equipment.definition.id).toBe("stone-pickaxe");
    await store.flush();
    store.dispose();
  });
  it("rejects a full-pack harvest without damaging the node or wearing the tool", async () => {
    const repo = await IndexedDBMutationRepository.open("stage4-full-hit"),
      store = new WorldMutationStore(repo, 60000);
    await store.loadSeed("full", defaultConfig);
    const full = fullInventory().snapshot();
    store.inventory.restore(full);
    const equipment = new EquipmentService(store),
      target = {
        id: resourceId("full", "tree", 0, 0, 1),
        kind: "tree" as const,
        chunkX: 0,
        chunkZ: 0,
      };
    const hit = applyResourceHit(target, undefined, ITEMS["stone-axe"])!;
    expect(
      store.commitHit(
        hit.mutation,
        hit.material,
        hit.reward,
        equipment.toolUid,
      ),
    ).toBe(false);
    expect(store.mutations.size).toBe(0);
    expect(store.inventory.get(30)?.durability).toBe(80);
    store.dispose();
  });
  it("adds fiber from the existing harvesting rules", () => {
    const target = {
      id: resourceId("fiber", "bush", 0, 0, 2),
      kind: "bush" as const,
      chunkX: 0,
      chunkZ: 0,
    };
    const first = applyResourceHit(target, undefined, ITEMS.hands)!;
    const second = applyResourceHit(target, first.mutation, ITEMS.hands)!;
    expect(first.material).toBe("fiber");
    expect(first.reward + second.reward).toBe(10);
    expect(second.destroyed).toBe(true);
  });
});
