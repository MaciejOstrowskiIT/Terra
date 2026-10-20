import {
  addToDraft,
  emptyInventory,
  makeItem,
  readInventory,
  type InventoryState,
} from "./InventoryService";
import { ITEMS } from "../items/ItemRegistry";
/** Stage 3 counters are converted once. Any unusually large legacy balance
 * remains in an explicit recovery reserve, never silently discarded. */
export function migrateInventory(raw: unknown): InventoryState {
  const value = raw as {
    version?: number;
    inventory?: unknown;
    resources?: Record<string, unknown>;
    loadout?: unknown[];
  };
  if (
    typeof value.version === "number" &&
    value.version >= 2 &&
    value.version <= 12
  )
    return readInventory(value.inventory);
  const state = emptyInventory();
  if (Array.isArray(value.loadout))
    for (let i = 0; i < 6; i++) {
      const id = value.loadout[i];
      if (
        typeof id === "string" &&
        Object.hasOwn(ITEMS, id) &&
        ITEMS[id].category === "tool" &&
        id !== "hands"
      )
        state.slots[30 + i] = makeItem(state, id, 1);
    }
  for (const id of ["wood", "stone", "fiber"]) {
    const rawQuantity = value.resources?.[id],
      q =
        typeof rawQuantity === "number" && Number.isFinite(rawQuantity)
          ? Math.max(0, Math.min(1e12, Math.floor(rawQuantity)))
          : 0;
    if (!q) continue;
    const preferred = Array.isArray(value.loadout)
      ? value.loadout.findIndex((item) => item === id)
      : -1;
    let left = q;
    if (preferred >= 0 && preferred < 6 && !state.slots[30 + preferred]) {
      const n = Math.min(q, ITEMS[id].maxStack);
      state.slots[30 + preferred] = makeItem(state, id, n);
      left -= n;
    }
    if (left) left = addToDraft(state, id, left);
    if (left) state.recovery[id] = left;
  }
  return state;
}
