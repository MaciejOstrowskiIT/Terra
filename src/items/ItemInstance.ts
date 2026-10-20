import { itemRegistry } from "./ItemRegistry";
import { itemMaximum } from "../crafting/EquipmentStats";
export interface ItemInstance {
  uid: string;
  itemId: string;
  quantity: number;
  durability?: number;
  metadata?: Record<string, string | number | boolean>;
}
export type InventorySlot = ItemInstance | null;
export const cloneItem = (v: InventorySlot): InventorySlot =>
  v ? { ...v, ...(v.metadata ? { metadata: { ...v.metadata } } : {}) } : null;
export function compatible(a: ItemInstance, b: ItemInstance): boolean {
  return (
    a.itemId === b.itemId &&
    a.durability === undefined &&
    b.durability === undefined &&
    !a.metadata &&
    !b.metadata
  );
}
export function readItem(raw: unknown, seen: Set<string>): InventorySlot {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as ItemInstance,
    d = itemRegistry.get(v.itemId);
  if (
    !d ||
    v.itemId === "hands" ||
    typeof v.uid !== "string" ||
    !/^i[1-9]\d{0,15}$/.test(v.uid) ||
    !Number.isSafeInteger(Number(v.uid.slice(1))) ||
    Number(v.uid.slice(1)) >= Number.MAX_SAFE_INTEGER - 10000 ||
    seen.has(v.uid) ||
    !Number.isSafeInteger(v.quantity) ||
    v.quantity <= 0 ||
    v.quantity > d.maxStack
  )
    return null;
  if (
    v.metadata?.upgradeLevel !== undefined &&
    (!Number.isInteger(v.metadata.upgradeLevel) ||
      Number(v.metadata.upgradeLevel) < 1 ||
      Number(v.metadata.upgradeLevel) > 4)
  )
    return null;
  if (
    d.durability &&
    (!Number.isFinite(v.durability) ||
      v.durability! <= 0 ||
      v.durability! > itemMaximum(v))
  )
    return null;
  const metadata: Record<string, string | number | boolean> = {};
  if (v.metadata && typeof v.metadata === "object")
    for (const [key, value] of Object.entries(v.metadata).slice(0, 16))
      if (
        key.length <= 64 &&
        ((typeof value === "string" && value.length <= 256) ||
          typeof value === "boolean" ||
          (typeof value === "number" && Number.isFinite(value)))
      )
        Object.defineProperty(metadata, key, {
          value,
          enumerable: true,
          writable: true,
          configurable: true,
        });
  if (Object.keys(metadata).length && v.quantity !== 1) return null;
  seen.add(v.uid);
  return {
    uid: v.uid,
    itemId: d.id,
    quantity: v.quantity,
    ...(d.durability ? { durability: v.durability } : {}),
    ...(Object.keys(metadata).length ? { metadata } : {}),
  };
}
