import { DefinitionRegistry } from "../mods/DefinitionRegistry";
import type { ItemDefinition } from "./ItemTypes";
import { registerTools } from "./definitions/Tools";
import { registerWeapons } from "./definitions/Weapons";
import { registerArmor } from "./definitions/Armor";
import { registerResources } from "./definitions/Resources";
import { registerConsumables } from "./definitions/Consumables";
import { registerPlaceables } from "./definitions/Placeables";
import { registerFishing } from "./definitions/Fishing";

export type { ItemDefinition } from "./ItemTypes";

export class ItemRegistry extends DefinitionRegistry<ItemDefinition> {
  override register(d: ItemDefinition): void {
    if (
      !Number.isSafeInteger(d.maxStack) ||
      d.maxStack < 1 ||
      (d.durability && d.maxStack !== 1)
    )
      throw new Error("Invalid or duplicate item definition");
    super.register(d);
  }
}

export const itemRegistry = new ItemRegistry();
registerTools(itemRegistry);
registerWeapons(itemRegistry);
registerArmor(itemRegistry);
registerResources(itemRegistry);
registerConsumables(itemRegistry);
registerPlaceables(itemRegistry);
registerFishing(itemRegistry);

export const ITEMS = itemRegistry.lookup;
