import { describe, expect, it } from "vitest";
import { InventoryService } from "../src/inventory/InventoryService";
import { CraftingService } from "../src/crafting/CraftingService";
import {
  CraftingViewStore,
  createCraftingView,
  createQueueView,
} from "../src/ui/react/features/inventory/CraftingViewStore";

function setup() {
  const inventory = new InventoryService();
  inventory.add("wood", 100);
  inventory.add("stone", 100);
  inventory.add("fiber", 100);
  const crafting = new CraftingService(inventory, () => 1000);
  const selection = {
    recipe: "stone-axe",
    category: "all",
    search: "",
    quantity: 1,
  };
  return {
    inventory,
    crafting,
    selection,
    read: () => createCraftingView(crafting, 1, selection),
  };
}

describe("React hand crafting", () => {
  it("keeps unchanged recipe snapshots stable while publishing actual material/quantity changes", () => {
    const { inventory, selection, read } = setup();
    const store = new CraftingViewStore(read());
    const initial = store.getSnapshot();
    let updates = 0;
    store.subscribe(() => updates++);
    store.publish(read());
    expect(store.getSnapshot()).toBe(initial);
    expect(updates).toBe(0);
    inventory.add("wood", 1);
    store.publish(read());
    expect(updates).toBe(1);
    expect(store.getSnapshot().recipes).toBe(initial.recipes);
    selection.quantity = 2;
    store.publish(read());
    expect(updates).toBe(2);
    expect(store.getSnapshot().quantity).toBe(2);
  });
  it("shows reserved material availability and releases it on cancellation", () => {
    const { crafting, read } = setup();
    expect(read().detail?.ingredients.find((i) => i.id === "wood")?.have).toBe(
      100,
    );
    expect(crafting.enqueue("stone-axe", 2).ok).toBe(true);
    expect(read().detail?.ingredients.find((i) => i.id === "wood")?.have).toBe(
      90,
    );
    crafting.cancel(crafting.jobs[0].id);
    expect(read().detail?.ingredients.find((i) => i.id === "wood")?.have).toBe(
      100,
    );
  });
  it("never enables the previous recipe when search has no matches", () => {
    const { selection, read } = setup();
    selection.search = "no-such-recipe-927";
    expect(read().recipes).toEqual([]);
    expect(read().detail).toBeNull();
    expect(read().canCraft).toBe(false);
  });
  it("resets quantity when filtering selects a different recipe", () => {
    const { selection, read } = setup();
    selection.quantity = 5;
    selection.search = "torch";
    expect(read().recipe).toBe("torch");
    expect(read().quantity).toBe(1);
  });
  it("uses service validation for invalid quantities and never mutates inventory", () => {
    const { inventory, selection, read } = setup();
    selection.quantity = 11;
    expect(read().canCraft).toBe(false);
    selection.quantity = Number.NaN;
    expect(read().canCraft).toBe(false);
    expect(inventory.count("wood")).toBe(100);
  });
  it("keeps queue timing notifications separate from recipe snapshots", () => {
    const { crafting, read } = setup();
    crafting.enqueue("stone-axe", 1);
    const store = new CraftingViewStore(read());
    const snapshot = store.getSnapshot();
    let recipeNotifications = 0;
    let queueNotifications = 0;
    store.subscribe(() => recipeNotifications++);
    const unsubscribe = store.subscribeQueue(() => queueNotifications++);
    store.tick(crafting.jobs, 1000);
    store.tick(crafting.jobs, 2000);
    store.tick(crafting.jobs, 2000);
    expect(recipeNotifications).toBe(0);
    expect(queueNotifications).toBe(2);
    expect(store.getSnapshot()).toBe(snapshot);
    expect(store.getQueueSnapshot()[0].fraction).toBeCloseTo(1 / 3);
    unsubscribe();
    store.tick([], 3000);
    expect(queueNotifications).toBe(2);
  });
  it("clamps progress and labels jobs waiting for their scheduled start", () => {
    const { crafting } = setup();
    crafting.enqueue("stone-axe", 1);
    crafting.enqueue("stone-axe", 1);
    const waiting = createQueueView(crafting.jobs, 1000)[1];
    expect(waiting.fraction).toBe(0);
    expect(waiting.time).toContain("Queued");
    expect(createQueueView(crafting.jobs, 999999)[0].fraction).toBe(1);
  });
});
