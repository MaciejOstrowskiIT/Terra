import { effectiveItem } from "../crafting/EquipmentStats";
import { type ItemDefinition } from "../items/ItemRegistry";
import type { ItemInstance } from "../items/ItemInstance";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
export class EquipmentService {
  constructor(private store: WorldMutationStore) {}
  get instance(): ItemInstance | null {
    return this.store.inventory.get(30 + this.store.selectedSlot);
  }
  get definition(): ItemDefinition {
    const d = effectiveItem(this.instance),
      multiplier = this.store.survival.stats.harvestingMultiplier;
    return multiplier === 1 || !d.damage
      ? d
      : {
          ...d,
          damage: {
            tree: d.damage.tree * multiplier,
            rock: d.damage.rock * multiplier,
            bush: d.damage.bush * multiplier,
          },
        };
  }
  get toolUid(): string | undefined {
    return this.instance?.durability !== undefined
      ? this.instance.uid
      : undefined;
  }
}
