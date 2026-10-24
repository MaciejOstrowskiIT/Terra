import type { InventoryService } from "../../../../inventory/InventoryService";
import { CURSOR_SLOT } from "../../../../inventory/InventoryService";
import { ITEMS } from "../../../../items/ItemRegistry";
import {
  effectiveItem,
  itemLevel,
  itemMaximum,
  upgradeRule,
} from "../../../../crafting/EquipmentStats";
import { weaponRegistry } from "../../../../combat/WeaponRegistry";

export interface SlotView {
  slot: number;
  name: string;
  icon: string;
  category?: string;
  keyLabel: string;
  ariaLabel: string;
  quantity: string;
  durability: number | null;
  occupied: boolean;
  locked: boolean;
  selected: boolean;
  equipped: boolean;
  hidden: boolean;
}
export interface ItemDetailsView {
  icon: string;
  category: string;
  name: string;
  description: string;
  facts: string;
  weaponFacts: string;
}
export interface InventoryView {
  slots: SlotView[];
  details: ItemDetailsView | null;
  useDisabled: boolean;
  tooltip: TooltipView | null;
  cursor: { icon: string; quantity: number; name: string } | null;
}
export interface TooltipView {
  icon: string;
  name: string;
  category: string;
  description: string;
  facts: string;
}
interface InventorySource {
  inventory: Pick<InventoryService, "get" | "isLocked">;
  selectedSlot: number;
  attributes: { damage: number };
  survival: { dead: boolean };
}
export interface InventorySelection {
  selected: number;
  search: string;
  category: string;
}

/** Presentation primitives only: no live ItemInstance references or inventory mutations. */
export function createInventoryView(
  source: InventorySource,
  selection: InventorySelection,
): InventoryView {
  const slots: SlotView[] = [];
  for (let slot = 0; slot < 40; slot++) {
    if (slot === CURSOR_SLOT) continue;
    const item = source.inventory.get(slot);
    const definition = item ? ITEMS[item.itemId] : undefined;
    const locked = source.inventory.isLocked(slot);
    const maximum = item && definition?.durability ? itemMaximum(item) : 0;
    const label =
      slot >= 37
        ? ["Head", "Chest", "Legs"][slot - 37]
        : slot < 30
          ? "Inventory"
          : "Hotbar";
    slots.push({
      slot,
      name: definition?.name ?? "Empty slot",
      icon: definition?.icon ?? "",
      category: definition?.category,
      keyLabel:
        slot >= 37
          ? ["HEAD", "CHEST", "LEGS"][slot - 37]
          : slot >= 30
            ? String(slot - 29)
            : "",
      ariaLabel: `${label} slot ${slot < 30 ? slot + 1 : slot - 29}: ${definition ? `${definition.name}, ${item!.quantity}` : "Empty"}${locked ? ", reserved for crafting" : ""}`,
      quantity:
        item && definition && definition.maxStack > 1
          ? item.quantity.toLocaleString("en-US")
          : "",
      durability:
        maximum > 0
          ? Math.min(
              100,
              Math.max(0, ((item?.durability ?? 0) / maximum) * 100),
            )
          : null,
      occupied: Boolean(item),
      locked,
      selected: slot === selection.selected,
      equipped: slot === 30 + source.selectedSlot,
      hidden:
        slot < 30 &&
        ((!!selection.search &&
          !definition?.name
            .toLowerCase()
            .includes(selection.search.toLowerCase())) ||
          (selection.category !== "all" &&
            definition?.category !== selection.category)),
    });
  }
  const held = source.inventory.get(CURSOR_SLOT);
  const item = held ?? source.inventory.get(selection.selected);
  const definition = item ? effectiveItem(item) : null;
  let details: ItemDetailsView | null = null;
  if (item && definition) {
    const level = itemLevel(item);
    const weapon = weaponRegistry.get(definition.id);
    const damage = weapon
      ? weapon.damage *
        (1 + (level - 1) * (upgradeRule(definition.id)?.damage ?? 0)) *
        source.attributes.damage
      : 0;
    details = {
      icon: definition.icon,
      category: held ? "IN HAND" : definition.category.toUpperCase(),
      name: definition.name + (level > 1 ? ` · Level ${level}` : ""),
      description: definition.description,
      facts: `${item.metadata?.charges ? `${item.metadata.charges} drinks · ` : ""}${item.quantity} item${item.quantity === 1 ? "" : "s"} · ${definition.weight} kg each${definition.durability ? ` · Durability ${item.durability} / ${definition.durability}` : ` · Stack ${definition.maxStack}`}`,
      weaponFacts: weapon
        ? `Damage ${damage.toFixed(1)} ${weapon.damageType} · Reach ${weapon.range} m · Stamina ${weapon.stamina} · ${weapon.kind === "bow" ? "Ranged" : "Melee"}`
        : "",
    };
  }
  return {
    slots,
    details,
    useDisabled:
      !definition ||
      definition.category !== "consumable" ||
      source.survival.dead,
    tooltip: null,
    cursor: held
      ? {
          icon: ITEMS[held.itemId].icon,
          quantity: held.quantity,
          name: ITEMS[held.itemId].name,
        }
      : null,
  };
}

function sameFields<T extends object>(a: T, b: T): boolean {
  return (Object.keys(a) as (keyof T)[]).every((key) => a[key] === b[key]);
}

/** Existing UI revisions publish here; snapshots stay cached between real changes. */
export class InventoryViewStore {
  private listeners = new Set<() => void>();
  constructor(private snapshot: InventoryView) {}
  getSnapshot = (): InventoryView => this.snapshot;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  publish(next: InventoryView): void {
    const previous = this.snapshot;
    next.slots = next.slots.map((slot, i) =>
      previous.slots[i] && sameFields(slot, previous.slots[i])
        ? previous.slots[i]
        : slot,
    );
    if (
      next.details &&
      previous.details &&
      sameFields(next.details, previous.details)
    )
      next.details = previous.details;
    if (
      next.useDisabled === previous.useDisabled &&
      next.details === previous.details &&
      next.tooltip === previous.tooltip &&
      JSON.stringify(next.cursor) === JSON.stringify(previous.cursor) &&
      next.slots.every((slot, i) => slot === previous.slots[i])
    )
      return;
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }
  setTooltip(tooltip: TooltipView): void {
    if (this.snapshot.tooltip && sameFields(tooltip, this.snapshot.tooltip))
      return;
    this.snapshot = { ...this.snapshot, tooltip };
    for (const listener of this.listeners) listener();
  }
  setCursor(cursor: InventoryView["cursor"]): void {
    if (JSON.stringify(cursor) === JSON.stringify(this.snapshot.cursor)) return;
    this.snapshot = { ...this.snapshot, cursor };
    for (const listener of this.listeners) listener();
  }
}
