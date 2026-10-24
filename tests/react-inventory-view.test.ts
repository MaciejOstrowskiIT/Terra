import { describe, expect, it } from "vitest";
import {
  InventoryService,
  CURSOR_SLOT,
} from "../src/inventory/InventoryService";
import { CraftingService } from "../src/crafting/CraftingService";
import {
  createInventoryView,
  InventoryViewStore,
} from "../src/ui/react/features/inventory/InventoryViewStore";

function setup() {
  const inventory = new InventoryService();
  const source = {
    inventory,
    selectedSlot: 0,
    attributes: { damage: 1.25 },
    survival: { dead: false },
  };
  const selection = { selected: 0, search: "", category: "all" };
  const read = () => createInventoryView(source, selection);
  return { inventory, source, selection, read };
}

describe("React inventory presentation boundary", () => {
  it("reflects split/move operations without retaining mutable inventory data", () => {
    const { inventory, read } = setup();
    inventory.add("wood", 20);
    const before = read();
    inventory.move(0, CURSOR_SLOT, 5);
    const after = read();
    expect(before.slots[0].quantity).toBe("20");
    expect(after.slots[0].quantity).toBe("15");
    expect(after.details?.category).toBe("IN HAND");
    expect(after.details?.facts).toContain("5 items");
    expect(after.slots.map((s) => s.slot)).not.toContain(CURSOR_SLOT);
    expect(after.slots).toHaveLength(39);
  });

  it("shows crafting reservations and clears them after cancellation", () => {
    const { inventory, read } = setup();
    inventory.add("wood", 20);
    inventory.add("stone", 20);
    const crafting = new CraftingService(inventory);
    expect(crafting.enqueue("stone-axe", 1).ok).toBe(true);
    expect(read().slots[0].locked).toBe(true);
    expect(read().slots[0].ariaLabel).toContain("reserved for crafting");
    crafting.cancel(crafting.jobs[0].id);
    expect(read().slots[0].locked).toBe(false);
  });

  it("filters the pack without hiding hotbar or armor addresses", () => {
    const { inventory, selection, read } = setup();
    inventory.add("wood", 3);
    inventory.add("stone", 3);
    selection.search = "WOOD";
    const view = read();
    expect(view.slots[0].hidden).toBe(false);
    expect(view.slots[1].hidden).toBe(true);
    expect(view.slots.filter((s) => s.slot >= 30).every((s) => !s.hidden)).toBe(
      true,
    );
    expect(view.slots.find((s) => s.slot === 37)?.keyLabel).toBe("HEAD");
  });

  it("caches unchanged snapshots and preserves unchanged slot identity", () => {
    const { inventory, selection, read } = setup();
    inventory.add("wood", 3);
    const store = new InventoryViewStore(read());
    const previous = store.getSnapshot();
    let notifications = 0;
    const unsubscribe = store.subscribe(() => notifications++);
    store.publish(read());
    expect(store.getSnapshot()).toBe(previous);
    expect(notifications).toBe(0);
    selection.selected = 1;
    store.publish(read());
    expect(notifications).toBe(1);
    expect(store.getSnapshot().slots[2]).toBe(previous.slots[2]);
    expect(store.getSnapshot().slots[1].selected).toBe(true);
    unsubscribe();
    inventory.add("stone", 1);
    store.publish(read());
    expect(notifications).toBe(1);
  });

  it("uses current weapon bonuses and disables consumption when dead", () => {
    const { inventory, source, read } = setup();
    inventory.add("stone-axe", 1);
    expect(read().details?.weaponFacts).toContain("Damage");
    inventory.drop(0, 1, inventory.get(0)!.uid);
    inventory.add("berries", 2);
    expect(read().useDisabled).toBe(false);
    source.survival.dead = true;
    expect(read().useDisabled).toBe(true);
  });
});
