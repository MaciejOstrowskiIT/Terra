import {
  cloneItem,
  compatible,
  readItem,
  type InventorySlot,
  type ItemInstance,
} from "../items/ItemInstance";
import { itemRegistry } from "../items/ItemRegistry";
import { transferDraft, quickTransferDraft } from "./InventoryTransfers";
export const MAIN_SLOTS = 30,
  HOTBAR_START = 30,
  HOTBAR_SLOTS = 6,
  CURSOR_SLOT = 36;
export interface InventoryState {
  slots: InventorySlot[];
  nextId: number;
  recovery: Record<string, number>;
}
export interface OperationResult {
  ok: boolean;
  error?: string;
}
export const emptyInventory = (): InventoryState => ({
  slots: Array<InventorySlot>(40).fill(null),
  nextId: 1,
  recovery: {},
});
export const copyInventory = (s: InventoryState): InventoryState => ({
  slots: s.slots.map(cloneItem),
  nextId: s.nextId,
  recovery: { ...s.recovery },
});
export const validQuantity = (q: number) =>
  Number.isSafeInteger(q) && q > 0 && q <= 1e12;
export function makeItem(
  s: InventoryState,
  itemId: string,
  quantity: number,
): ItemInstance {
  const d = itemRegistry.get(itemId)!;
  return {
    uid: `i${s.nextId++}`,
    itemId,
    quantity,
    ...(d.durability ? { durability: d.durability } : {}),
  };
}
/** Partial draft insertion; callers choose whether overflow can commit. */
export function addToDraft(
  s: InventoryState,
  itemId: string,
  quantity: number,
  indices = Array.from({ length: 36 }, (_, i) => i),
  locked: (slot: number) => boolean = () => false,
): number {
  const d = itemRegistry.get(itemId);
  if (!d || itemId === "hands" || !validQuantity(quantity)) return quantity;
  let left = quantity;
  if (!d.durability)
    for (const i of indices) {
      const a = s.slots[i];
      if (
        locked(i) ||
        !a ||
        a.itemId !== itemId ||
        a.metadata ||
        a.durability !== undefined
      )
        continue;
      const n = Math.min(left, d.maxStack - a.quantity);
      a.quantity += n;
      left -= n;
      if (!left) return 0;
    }
  for (const i of indices)
    if (!locked(i) && !s.slots[i]) {
      const n = Math.min(left, d.maxStack);
      s.slots[i] = makeItem(s, itemId, n);
      left -= n;
      if (!left) break;
    }
  return left;
}
export function readInventory(raw: unknown): InventoryState {
  const s = emptyInventory();
  if (!raw || typeof raw !== "object") return s;
  const v = raw as InventoryState,
    seen = new Set<string>();
  if (Array.isArray(v.slots))
    for (let i = 0; i < 40; i++) {
      const a = readItem(v.slots[i], seen);
      if (
        i < 37 ||
        !a ||
        itemRegistry.get(a.itemId)?.armor?.slot ===
          ["head", "chest", "legs"][i - 37]
      )
        s.slots[i] = a;
    }
  s.nextId = Math.max(1, ...[...seen].map((uid) => Number(uid.slice(1)) + 1));
  if (
    Number.isSafeInteger(v.nextId) &&
    v.nextId >= s.nextId &&
    v.nextId < Number.MAX_SAFE_INTEGER - 10000
  )
    s.nextId = v.nextId;
  if (v.recovery && typeof v.recovery === "object")
    for (const [id, q] of Object.entries(v.recovery))
      if (itemRegistry.get(id)?.category === "resource" && validQuantity(q))
        s.recovery[id] = q;
  return s;
}
/** Synchronous atomic operations. UI never owns inventory state. */
export class InventoryService {
  private state = emptyInventory();
  revision = 0;
  onChange: () => void = () => {};
  isLocked: (slot: number) => boolean = () => false;
  get slots(): readonly InventorySlot[] {
    return this.state.slots.map(cloneItem);
  }
  get recovery(): Readonly<Record<string, number>> {
    return { ...this.state.recovery };
  }
  get(slot: number): InventorySlot {
    return cloneItem(this.state.slots[slot] ?? null);
  }
  snapshot(): InventoryState {
    return copyInventory(this.state);
  }
  restore(s: InventoryState, notify = false): void {
    this.state = copyInventory(s);
    this.revision++;
    if (notify) this.onChange();
  }
  count(id: string, includeCursor = true): number {
    return this.state.slots.reduce(
      (n, a, i) =>
        n +
        (a?.itemId === id && (includeCursor || i !== CURSOR_SLOT)
          ? a.quantity
          : 0),
      0,
    );
  }
  atomic(
    operation: (draft: InventoryState) => boolean,
    notify = true,
  ): OperationResult {
    const draft = this.snapshot();
    if (!operation(draft))
      return { ok: false, error: "Not enough room or invalid operation." };
    if (
      draft.slots.length !== 40 ||
      !Number.isSafeInteger(draft.nextId) ||
      draft.nextId < 1 ||
      draft.nextId >= Number.MAX_SAFE_INTEGER - 10000
    )
      return { ok: false, error: "Invalid inventory state." };
    const seen = new Set<string>();
    for (const a of draft.slots)
      if (a && !readItem(a, seen))
        return { ok: false, error: "Invalid item state." };
    for (let i = 37; i < 40; i++)
      if (
        draft.slots[i] &&
        itemRegistry.get(draft.slots[i]!.itemId)?.armor?.slot !==
          ["head", "chest", "legs"][i - 37]
      )
        return {
          ok: false,
          error: "Choose armor that fits this equipment slot.",
        };
    this.restore(draft, notify);
    return { ok: true };
  }
  add(id: string, q: number): OperationResult {
    if (!validQuantity(q) || !itemRegistry.get(id) || id === "hands")
      return { ok: false, error: "Invalid item quantity." };
    return this.atomic(
      (d) => addToDraft(d, id, q, undefined, this.isLocked) === 0,
    );
  }
  move(
    from: number,
    to: number,
    quantity?: number,
    expectedUid?: string,
  ): OperationResult {
    if (
      !this.validSlot(from) ||
      !this.validSlot(to) ||
      from === to ||
      this.isLocked(from) ||
      this.isLocked(to)
    )
      return { ok: false, error: "That slot is reserved for crafting." };
    return this.atomic((draft) =>
      transferDraft(draft, from, draft, to, draft, quantity, expectedUid),
    );
  }
  split(from: number, to: number, q?: number): OperationResult {
    const a = this.get(from);
    if (!a || a.quantity < 2 || this.get(to))
      return { ok: false, error: "Choose an empty destination for a split." };
    return this.move(from, to, q ?? Math.ceil(a.quantity / 2), a.uid);
  }
  quickTransfer(from: number, uid?: string): OperationResult {
    if (!this.validSlot(from) || from === CURSOR_SLOT || this.isLocked(from))
      return { ok: false, error: "This item is reserved." };
    const destinations =
      from < 30
        ? [30, 31, 32, 33, 34, 35]
        : Array.from({ length: 30 }, (_, i) => i);
    return this.atomic((draft) =>
      quickTransferDraft(
        draft,
        from,
        draft,
        destinations,
        draft,
        this.isLocked,
        uid,
      ),
    );
  }
  returnCursor(preferred?: number): OperationResult {
    const a = this.get(CURSOR_SLOT);
    if (!a) return { ok: true };
    if (
      preferred !== undefined &&
      !this.get(preferred) &&
      !this.isLocked(preferred)
    ) {
      const result = this.move(CURSOR_SLOT, preferred);
      if (result.ok) return result;
    }
    for (let i = 0; i < 36; i++) {
      const b = this.get(i);
      if (
        !this.isLocked(i) &&
        (!b ||
          (compatible(a, b) &&
            a.quantity + b.quantity <= itemRegistry.get(a.itemId)!.maxStack))
      )
        return this.move(CURSOR_SLOT, i);
    }
    return { ok: false, error: "Place the held stack before closing." };
  }
  drop(slot: number, q: number, uid: string): OperationResult {
    if (!this.validSlot(slot) || this.isLocked(slot) || !validQuantity(q))
      return { ok: false, error: "Invalid drop." };
    return this.atomic((d) => {
      const a = d.slots[slot];
      if (!a || a.uid !== uid || q > a.quantity) return false;
      a.quantity -= q;
      if (!a.quantity) d.slots[slot] = null;
      return true;
    });
  }
  recover(): OperationResult {
    return this.atomic((d) => {
      let changed = false;
      for (const [id, q] of Object.entries(d.recovery)) {
        const left = addToDraft(d, id, q, undefined, this.isLocked);
        if (left < q) {
          changed = true;
          if (left) d.recovery[id] = left;
          else delete d.recovery[id];
        }
      }
      return changed;
    });
  }
  private validSlot(i: number): boolean {
    return Number.isInteger(i) && i >= 0 && i <= 39;
  }
}
