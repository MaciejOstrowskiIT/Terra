import { compatible } from "../items/ItemInstance";
import { itemRegistry } from "../items/ItemRegistry";
import { validQuantity, type InventoryState } from "./InventoryService";
/** Shared item-instance transfer, usable by pack, cursor and world containers.
 * The caller owns the transaction drafts and global UID allocator. */
export function transferDraft(
  from: InventoryState,
  source: number,
  to: InventoryState,
  destination: number,
  allocator: InventoryState,
  quantity?: number,
  uid?: string,
): boolean {
  if (
    !Number.isInteger(source) ||
    !Number.isInteger(destination) ||
    source < 0 ||
    destination < 0 ||
    source >= from.slots.length ||
    destination >= to.slots.length ||
    (from === to && source === destination)
  )
    return false;
  const a = from.slots[source],
    b = to.slots[destination];
  if (!a || (uid && a.uid !== uid)) return false;
  const q = quantity ?? a.quantity;
  if (!validQuantity(q) || q > a.quantity) return false;
  if (!b) {
    to.slots[destination] =
      q === a.quantity
        ? a
        : { ...a, uid: `i${allocator.nextId++}`, quantity: q };
    if (q === a.quantity) from.slots[source] = null;
    else a.quantity -= q;
  } else if (compatible(a, b)) {
    const n = Math.min(q, itemRegistry.get(a.itemId)!.maxStack - b.quantity);
    if (n <= 0) return false;
    b.quantity += n;
    a.quantity -= n;
    if (!a.quantity) from.slots[source] = null;
  } else {
    if (q !== a.quantity) return false;
    from.slots[source] = b;
    to.slots[destination] = a;
  }
  return true;
}
export function quickTransferDraft(
  from: InventoryState,
  source: number,
  to: InventoryState,
  destinations: number[],
  allocator: InventoryState,
  locked: (i: number) => boolean = () => false,
  uid?: string,
): boolean {
  const a = from.slots[source];
  if (!a || (uid && a.uid !== uid)) return false;
  let changed = false;
  for (const i of destinations) {
    const b = to.slots[i];
    if (locked(i) || !b || !compatible(a, b)) continue;
    if (transferDraft(from, source, to, i, allocator)) changed = true;
    if (!from.slots[source]) return changed;
  }
  for (const i of destinations)
    if (!locked(i) && !to.slots[i]) {
      if (transferDraft(from, source, to, i, allocator)) changed = true;
      break;
    }
  return changed;
}
