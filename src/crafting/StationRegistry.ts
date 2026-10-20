import { DefinitionRegistry } from "../mods/DefinitionRegistry";
import type { CollisionShape } from "../building/BuildingRegistry";
export type StationModel =
  "workbench" | "furnace" | "forge" | "kiln" | "repair";
export interface StationDefinition {
  id: string;
  name: string;
  itemId: string;
  tier: number;
  recipes: string[];
  fuels: string[];
  fuelRate: number;
  inputSlots: number;
  outputSlots: number;
  speed: number;
  maxLevel: number;
  interactionRange: number;
  model: StationModel;
  colliders: CollisionShape[];
  upgradeCosts: { itemId: string; quantity: number }[];
}
export interface FuelDefinition {
  id: string;
  itemId: string;
  energy: number;
  duration: number;
  stations: string[];
  temperature?: number;
}
export interface TechnologyDefinition {
  id: string;
  name: string;
  tier: number;
  prerequisites: string[];
  discover: string[];
  station?: string;
  stationLevel?: number;
}
export interface UpgradeDefinition {
  id: string;
  items: string[];
  station: string;
  stationTier: number;
  maxLevel: number;
  costs: { itemId: string; quantity: number }[];
  damage: number;
  harvest: number;
  durability: number;
  armor: number;
}
export interface RepairDefinition {
  id: string;
  items: string[];
  stations: string[];
  costs: { itemId: string; quantity: number }[];
  partial: boolean;
}
export const stationRegistry = new DefinitionRegistry<StationDefinition>();
export const fuelRegistry = new DefinitionRegistry<FuelDefinition>();
export const technologyRegistry =
  new DefinitionRegistry<TechnologyDefinition>();
export const upgradeRegistry = new DefinitionRegistry<UpgradeDefinition>();
export const repairRegistry = new DefinitionRegistry<RepairDefinition>();
const station = (
  name: string,
  model: StationModel,
  tier: number,
  fuels: string[] = [],
) =>
  stationRegistry.register({
    id: `terra:${name}`,
    name: (
      {
        workbench: "Workbench",
        furnace: "Furnace",
        forge: "Forge",
        "charcoal-kiln": "Charcoal Kiln",
        "repair-station": "Repair Station",
      } as Record<string, string>
    )[name],
    itemId: name,
    tier,
    recipes: ["*"],
    fuels,
    fuelRate: 1,
    inputSlots: 8,
    outputSlots: 8,
    speed: 1,
    maxLevel: 4,
    interactionRange: 3,
    model,
    colliders: [
      {
        half:
          model === "workbench" || model === "repair"
            ? [1.1, 0.65, 0.58]
            : [0.8, 1, 0.8],
        center:
          model === "workbench" || model === "repair"
            ? [0, 0.65, 0]
            : [0, 1, 0],
      },
    ],
    upgradeCosts: [
      {
        itemId: tier >= 2 ? "bronze-ingot" : "wood",
        quantity: tier >= 2 ? 6 : 15,
      },
      { itemId: "stone", quantity: 10 },
    ],
  });
station("workbench", "workbench", 1);
station("furnace", "furnace", 1, ["terra:charcoal"]);
station("forge", "forge", 2);
station("charcoal-kiln", "kiln", 0, ["terra:wood"]);
station("repair-station", "repair", 1);
fuelRegistry.register({
  id: "terra:wood",
  itemId: "wood",
  energy: 30,
  duration: 30,
  temperature: 650,
  stations: ["terra:charcoal-kiln"],
});
fuelRegistry.register({
  id: "terra:charcoal",
  itemId: "charcoal",
  energy: 60,
  duration: 60,
  temperature: 1200,
  stations: ["terra:furnace"],
});
technologyRegistry.register({
  id: "terra:primitive",
  name: "Primitive",
  tier: 0,
  prerequisites: [],
  discover: [],
});
technologyRegistry.register({
  id: "terra:workshop",
  name: "Workshop",
  tier: 1,
  prerequisites: ["terra:primitive"],
  discover: [],
  station: "terra:workbench",
  stationLevel: 1,
});
technologyRegistry.register({
  id: "terra:bronze-age",
  name: "Bronze Age",
  tier: 2,
  prerequisites: ["terra:workshop"],
  discover: ["copper-ingot", "tin-ingot"],
});
technologyRegistry.register({
  id: "terra:iron-age",
  name: "Iron Age",
  tier: 3,
  prerequisites: ["terra:bronze-age"],
  discover: ["bronze-ingot"],
  station: "terra:forge",
  stationLevel: 2,
});
const groups = [
  {
    name: "stone",
    items: [
      "stone-axe",
      "stone-pickaxe",
      "reinforced-pickaxe",
      "wooden-club",
      "stone-spear",
      "wooden-bow",
      "leather-hood",
      "leather-chestpiece",
      "leather-pants",
    ],
    station: "terra:workbench",
    tier: 1,
    material: "stone",
  },
  {
    name: "bronze",
    items: [
      "bronze-axe",
      "bronze-pickaxe",
      "bronze-sword",
      "bronze-chestplate",
    ],
    station: "terra:forge",
    tier: 2,
    material: "bronze-ingot",
  },
  {
    name: "iron",
    items: [
      "iron-axe",
      "iron-pickaxe",
      "iron-sword",
      "iron-spear",
      "iron-helmet",
      "iron-chestplate",
      "iron-leggings",
    ],
    station: "terra:forge",
    tier: 3,
    material: "iron-ingot",
  },
];
for (const g of groups) {
  upgradeRegistry.register({
    id: `terra:${g.name}-upgrades`,
    items: g.items,
    station: g.station,
    stationTier: g.tier,
    maxLevel: 4,
    costs: [
      { itemId: g.material, quantity: 2 },
      { itemId: "fiber", quantity: 2 },
    ],
    damage: 0.15,
    harvest: 0.2,
    durability: 0.25,
    armor: 0.12,
  });
  repairRegistry.register({
    id: `terra:${g.name}-repairs`,
    items: g.items,
    stations: [g.station, "terra:repair-station"],
    costs: [
      { itemId: g.material, quantity: 3 },
      { itemId: "fiber", quantity: 2 },
    ],
    partial: false,
  });
}
