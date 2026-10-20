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
    return effectiveItem(this.instance);
  }
  get toolUid(): string | undefined {
    return this.instance?.durability !== undefined
      ? this.instance.uid
      : undefined;
  }
}
