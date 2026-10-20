import { DefinitionRegistry } from "../mods/DefinitionRegistry";
export interface FishDefinition {
  id: string;
  name: string;
  itemId: string;
  waterTypes: ("river" | "lake" | "ocean" | "cave")[];
  minDepth: number;
  maxDepth: number;
  temperature: [number, number];
  rarity: number;
  bite: number;
  resistance: number;
  dawnBonus: number;
  rainBonus: number;
  baits: string[];
}
export interface RodDefinition {
  id: string;
  itemId: string;
  range: number;
  chargeTime: number;
  strength: number;
  wear: number;
}
export interface BaitDefinition {
  id: string;
  itemId: string;
  biteMultiplier: number;
  species: string[];
}
export const fishRegistry = new DefinitionRegistry<FishDefinition>(),
  rodRegistry = new DefinitionRegistry<RodDefinition>(),
  baitRegistry = new DefinitionRegistry<BaitDefinition>();
const species: [
  string,
  string,
  ("river" | "lake" | "ocean")[],
  number,
  number,
  number,
][] = [
  ["trout", "Trout", ["river"], 0.8, 0.7, 0.48],
  ["carp", "Carp", ["lake", "river"], 1, 0.65, 0.58],
  ["perch", "Perch", ["river", "lake"], 0.6, 1, 0.32],
  ["cod", "Cod", ["ocean"], 2, 0.6, 0.65],
  ["mackerel", "Mackerel", ["ocean"], 0.8, 1, 0.4],
];
for (const [id, name, waterTypes, minDepth, rarity, resistance] of species)
  fishRegistry.register({
    id: "terra:" + id,
    name,
    itemId: id,
    waterTypes,
    minDepth,
    maxDepth: 200,
    temperature: id === "trout" ? [-15, 22] : [-15, 45],
    rarity,
    bite: 0.8,
    resistance,
    dawnBonus: 1.5,
    rainBonus: 1.25,
    baits: ["terra:grub"],
  });
rodRegistry.register({
  id: "terra:rod",
  itemId: "fishing-rod",
  range: 24,
  chargeTime: 1.5,
  strength: 1,
  wear: 1,
});
baitRegistry.register({
  id: "terra:grub",
  itemId: "fishing-bait",
  biteMultiplier: 1.25,
  species: [],
});
