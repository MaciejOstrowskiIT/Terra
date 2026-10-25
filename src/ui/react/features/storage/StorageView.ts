import type { WorldMutationStore } from "../../../../persistence/WorldMutationStore";
import { stationSlots } from "../../../../crafting/StationService";
import { itemMaximum } from "../../../../crafting/EquipmentStats";
import { ITEMS } from "../../../../items/ItemRegistry";
import type { SlotView } from "../inventory/InventoryViewStore";

export interface StorageSlotView {
  side: "player" | "container";
  zone?: "input" | "fuel" | "output";
  appearance: SlotView;
}
export interface StorageView {
  title: string;
  eyebrow: string;
  isStation: boolean;
  containerTitle: string;
  playerCount: string;
  containerCount: string;
  slots: StorageSlotView[];
  selectedName: string;
  selectedDescription: string;
  saveStatus: string;
  notice: string;
}
export function createStorageView(
  store: WorldMutationStore,
  id: string,
): StorageView {
  const building = store.buildings.get(id),
    box = building?.container;
  const station = store.stations.definition(id),
    zones = station ? stationSlots(station) : undefined;
  const size = box ? store.buildings.containerSize(id) : 0;
  const slots: StorageSlotView[] = [];
  for (const side of ["player", "container"] as const)
    for (let slot = 0; slot < (side === "player" ? 36 : size); slot++) {
      const item =
        side === "player" ? store.inventory.get(slot) : box?.slots[slot];
      const definition = item ? ITEMS[item.itemId] : undefined;
      const zone =
        side === "container" && zones
          ? zones.inputs.includes(slot)
            ? "input"
            : slot === zones.fuel
              ? "fuel"
              : "output"
          : undefined;
      const maximum = item && definition?.durability ? itemMaximum(item) : 0;
      slots.push({
        side,
        zone,
        appearance: {
          slot,
          name: definition?.name ?? "Empty slot",
          icon: definition?.icon ?? "",
          category: definition?.category,
          keyLabel:
            side === "player" && slot >= 30
              ? String(slot - 29)
              : zone === "input"
                ? `IN ${slot + 1}`
                : zone === "fuel"
                  ? "FUEL"
                  : zone === "output"
                    ? `OUT ${slot - zones!.fuel}`
                    : "",
          ariaLabel: `${zone ? `${zone} slot` : side === "player" ? "Player slot" : "Storage slot"} ${slot + 1}: ${definition ? `${definition.name}, ${item!.quantity}` : "Empty"}`,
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
          occupied: !!item,
          locked:
            side === "player"
              ? store.inventory.isLocked(slot)
              : store.buildings.containerLocked(id, slot),
          selected: false,
          equipped: false,
          hidden:
            side === "container" && zone === "fuel" && !station?.fuels.length,
        },
      });
    }
  return {
    title:
      station?.name ??
      (building?.type === "loot-bag" ? "Recover belongings" : "Storage"),
    eyebrow: station ? "TERRA / CRAFT & PROGRESS" : "TERRA / HOMESTEAD STORAGE",
    isStation: !!station,
    containerTitle: station
      ? station.name +
        (station.fuels.length
          ? " · input / fuel / output"
          : " · input / output")
      : building?.type === "loot-bag"
        ? "Lost belongings · 40 slots"
        : "Wooden storage box · 18 slots",
    playerCount: `${store.inventory.slots.slice(0, 36).filter(Boolean).length} / 36 used`,
    containerCount: `${box?.slots.filter(Boolean).length ?? 0} / ${size} used`,
    slots,
    selectedName: "Choose a stack",
    selectedDescription:
      "LMB picks up or places. RMB splits or transfers one. Shift + click moves a stack across. Drag to move or swap.",
    saveStatus: store.status,
    notice: "Both inventories share one atomic save.",
  };
}
