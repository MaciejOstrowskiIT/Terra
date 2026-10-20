import type { HeldItemGeometry } from "./HeldItemGeometry";
import type { HeldItemMaterials } from "./HeldItemMaterials";
import type { HeldItemModel } from "./HeldItemTypes";
import { createAxeModel } from "./models/AxeModel";
import { createPickaxeModel } from "./models/PickaxeModel";
import { createClubModel } from "./models/ClubModel";
import { createSpearModel } from "./models/SpearModel";
import { createSwordModel } from "./models/SwordModel";
import { createBowModel } from "./models/BowModel";
import { createTorchModel } from "./models/TorchModel";
import { createFishingRodModel } from "./models/FishingRodModel";

/** Jedno miejsce do rejestrowania nowych rodzajów przedmiotów. */
export function createHeldItemModels(
  geometry: HeldItemGeometry,
  materials: HeldItemMaterials,
): Map<string, HeldItemModel> {
  return new Map<string, HeldItemModel>([
    ["axe", createAxeModel(geometry, materials)],
    ["pickaxe", createPickaxeModel(geometry, materials)],
    ["club", createClubModel(geometry, materials)],
    ["spear", createSpearModel(geometry, materials)],
    ["sword", createSwordModel(geometry, materials)],
    ["bow", createBowModel(geometry, materials)],
    ["torch", createTorchModel(geometry, materials)],
    ["rod", createFishingRodModel(geometry, materials)],
  ]);
}
