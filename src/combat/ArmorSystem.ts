import { effectiveItem } from "../crafting/EquipmentStats";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import { ITEMS } from "../items/ItemRegistry";
import type { DamageType, HitLocation } from "./CombatTypes";
export const ARMOR_SLOTS = { head: 37, chest: 38, legs: 39 } as const;
export class ArmorSystem {
  constructor(
    private store: Pick<WorldMutationStore, "inventory" | "survival">,
  ) {}
  mitigation(location: HitLocation, type: DamageType): number {
    const index = location === "head" ? 37 : location === "torso" ? 38 : 39,
      a = this.store.inventory.get(index);
    const equipment =
      a && a.durability! > 0
        ? Math.max(
            0,
            Math.min(0.8, effectiveItem(a).armor?.mitigation[type] ?? 0),
          )
        : 0;
    return 1 - (1 - equipment) * (1 - this.store.survival.stats.armorBonus);
  }
  wear(location: HitLocation, damage: number): void {
    const slot = location === "head" ? 37 : location === "torso" ? 38 : 39;
    if (!this.store.inventory.get(slot)) return;
    let broken = false;
    this.store.inventory.atomic((d) => {
      const a = d.slots[slot];
      if (!a?.durability) return false;
      a.durability -= Math.max(1, Math.ceil(damage / 15));
      if (a.durability <= 0) {
        d.slots[slot] = null;
        broken = true;
      }
      return true;
    }, false);
    if (broken)
      this.store.survival.onMessage(
        "Armor broken. That slot no longer provides protection.",
      );
  }
}
