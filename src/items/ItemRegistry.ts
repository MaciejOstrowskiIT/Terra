import type { DamageType } from "../combat/CombatTypes";
import { DefinitionRegistry } from "../mods/DefinitionRegistry";
import type { ResourceKind } from "../resources/ResourceIdentity";
export interface ItemDefinition {
  id: string;
  name: string;
  description: string;
  icon: string;
  category: "tool" | "resource" | "consumable" | "placeable" | "armor";
  maxStack: number;
  weight: number;
  armor?: {
    slot: "head" | "chest" | "legs";
    mitigation: Record<DamageType, number>;
  };
  durability?: number;
  miningTier?: number;
  cooldown?: number;
  meleeDamage?: number;
  damage?: Record<ResourceKind, number>;
  equipment?: {
    model:
      "axe" | "pickaxe" | "club" | "spear" | "sword" | "bow" | "torch" | "rod";
    wearPerHit: number;
    melee?: number;
  };
  placeable?: {
    kind: "campfire" | "storage" | "sleeping-bag" | "torch" | "station";
    stage: 5 | 6 | 11 | 13;
  };
}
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
const definitions: ItemDefinition[] = [
  {
    id: "torch",
    name: "Torch",
    description:
      "A warm carried light. Equip in the hotbar; B places a standing torch on rock or a deck.",
    icon: "torch",
    category: "placeable",
    maxStack: 10,
    weight: 0.4,
    equipment: { model: "torch", wearPerHit: 0 },
    placeable: { kind: "torch", stage: 11 },
  },
  {
    id: "reinforced-pickaxe",
    name: "Reinforced Stone Pickaxe",
    description:
      "A rope-bound heavy stone mining pick. Tier 2: iron ore and crystals. No smelting required.",
    icon: "pickaxe",
    category: "tool",
    maxStack: 1,
    weight: 3,
    durability: 160,
    miningTier: 2,
    cooldown: 0.7,
    damage: { tree: 10, rock: 65, bush: 8 },
    equipment: { model: "pickaxe", wearPerHit: 1, melee: 14 },
  },
  ...(["copper-ore", "tin-ore", "iron-ore", "crystal"] as const).map((id) => ({
    id,
    name: {
      "copper-ore": "Copper Ore",
      "tin-ore": "Tin Ore",
      "iron-ore": "Iron Ore",
      crystal: "Crystal",
    }[id],
    description: "Mined underground. Refine ore in a fueled furnace.",
    icon: id === "crystal" ? "crystal" : "stone",
    category: "resource" as const,
    maxStack: 100,
    weight: 0.4,
  })),
  {
    id: "stone-spear",
    name: "Stone Spear",
    description: "A long thrusting weapon. RMB blocks frontal melee attacks.",
    icon: "spear",
    category: "tool",
    maxStack: 1,
    weight: 1.5,
    durability: 100,
    cooldown: 0.73,
    damage: { tree: 6, rock: 3, bush: 12 },
    equipment: { model: "spear", wearPerHit: 1, melee: 24 },
  },
  {
    id: "iron-sword",
    name: "Iron Sword",
    description: "Forged iron blade. Craft at a tier 3 forge.",
    icon: "sword",
    category: "tool",
    maxStack: 1,
    weight: 2,
    durability: 200,
    cooldown: 0.6,
    damage: { tree: 10, rock: 3, bush: 30 },
    equipment: { model: "sword", wearPerHit: 1, melee: 32 },
  },
  {
    id: "wooden-bow",
    name: "Wooden Bow",
    description:
      "Hold LMB to draw; release to fire. Uses stone arrows first, then wooden arrows.",
    icon: "bow",
    category: "tool",
    maxStack: 1,
    weight: 1,
    durability: 100,
    cooldown: 0.45,
    equipment: { model: "bow", wearPerHit: 1 },
  },
  {
    id: "wooden-arrow",
    name: "Wooden Arrow",
    description:
      "Bow ammunition. Light wooden point; less damage than a stone arrow.",
    icon: "arrow",
    category: "resource",
    maxStack: 100,
    weight: 0.02,
  },
  {
    id: "stone-arrow",
    name: "Stone Arrow",
    description:
      "Bow ammunition. A sharp stone tip deals increased piercing damage.",
    icon: "arrow",
    category: "resource",
    maxStack: 100,
    weight: 0.03,
  },
  {
    id: "leather-hood",
    name: "Leather Hood",
    description:
      "Head armor. Equip from the pack; protects against location-specific damage.",
    icon: "hood",
    category: "armor",
    maxStack: 1,
    weight: 0.5,
    durability: 80,
    armor: {
      slot: "head",
      mitigation: { blunt: 0.12, slashing: 0.25, piercing: 0.18 },
    },
  },
  {
    id: "leather-chestpiece",
    name: "Leather Chestpiece",
    description: "Torso armor. Reduces damage and wears on successful hits.",
    icon: "armor",
    category: "armor",
    maxStack: 1,
    weight: 2,
    durability: 140,
    armor: {
      slot: "chest",
      mitigation: { blunt: 0.2, slashing: 0.3, piercing: 0.22 },
    },
  },
  {
    id: "leather-pants",
    name: "Leather Pants",
    description: "Leg armor. Mitigates limb hits; broken armor is removed.",
    icon: "pants",
    category: "armor",
    maxStack: 1,
    weight: 1.2,
    durability: 110,
    armor: {
      slot: "legs",
      mitigation: { blunt: 0.15, slashing: 0.25, piercing: 0.18 },
    },
  },

  {
    id: "raw-meat",
    name: "Raw meat",
    description: "+15 hunger. Raw meat causes food poisoning; cook first.",
    icon: "meat",
    category: "consumable",
    maxStack: 50,
    weight: 0.25,
  },
  {
    id: "small-raw-meat",
    name: "Small raw meat",
    description: "+8 hunger. Cook before eating to avoid illness.",
    icon: "meat",
    category: "consumable",
    maxStack: 50,
    weight: 0.1,
  },
  {
    id: "cooked-meat",
    name: "Cooked meat",
    description: "+45 hunger. A hearty, safely cooked meal.",
    icon: "meat",
    category: "consumable",
    maxStack: 50,
    weight: 0.25,
  },
  {
    id: "cooked-small-meat",
    name: "Cooked small meat",
    description: "+25 hunger. A small, safe meal.",
    icon: "meat",
    category: "consumable",
    maxStack: 50,
    weight: 0.1,
  },
  {
    id: "deer-hide",
    name: "Deer hide",
    description: "Hide harvested from a deer. Ready for future recipes.",
    icon: "hide",
    category: "resource",
    maxStack: 50,
    weight: 0.2,
  },
  {
    id: "leather",
    name: "Leather",
    description: "Tough boar leather for future equipment.",
    icon: "hide",
    category: "resource",
    maxStack: 50,
    weight: 0.2,
  },
  {
    id: "wolf-pelt",
    name: "Wolf pelt",
    description: "Thick fur harvested from a wolf.",
    icon: "hide",
    category: "resource",
    maxStack: 50,
    weight: 0.3,
  },
  {
    id: "rabbit-fur",
    name: "Rabbit fur",
    description: "Soft rabbit fur for future crafting.",
    icon: "hide",
    category: "resource",
    maxStack: 50,
    weight: 0.05,
  },

  {
    id: "berries",
    name: "Wild berries",
    description: "+8 hunger · +4 thirst. Sweet berries from temperate bushes.",
    icon: "berries",
    category: "consumable",
    maxStack: 50,
    weight: 0.02,
  },
  {
    id: "mushrooms",
    name: "Raw mushrooms",
    description:
      "+12 hunger · causes food poisoning. Cook at a campfire first.",
    icon: "mushroom",
    category: "consumable",
    maxStack: 50,
    weight: 0.04,
  },
  {
    id: "cooked-mushrooms",
    name: "Cooked mushrooms",
    description: "+28 hunger. A safe, warm meal.",
    icon: "mushroom",
    category: "consumable",
    maxStack: 50,
    weight: 0.04,
  },
  {
    id: "edible-greens",
    name: "Edible greens",
    description: "+10 hunger · +2 thirst. Recognizable wild leaves.",
    icon: "fiber",
    category: "consumable",
    maxStack: 50,
    weight: 0.02,
  },
  {
    id: "water-container",
    name: "Water flask",
    description:
      "Select and press F near water to fill. Boil dirty water at a campfire.",
    icon: "water",
    category: "resource",
    maxStack: 1,
    weight: 0.2,
  },
  {
    id: "clean-water",
    name: "Clean water flask",
    description: "3 drinks · +35 thirst each. Leaves an empty flask.",
    icon: "water",
    category: "consumable",
    maxStack: 1,
    weight: 1,
  },
  {
    id: "dirty-water",
    name: "Dirty water flask",
    description:
      "3 drinks · +25 thirst each · causes food poisoning. Boil first.",
    icon: "water",
    category: "consumable",
    maxStack: 1,
    weight: 1,
  },
  {
    id: "sleeping-bag",
    name: "Sleeping bag",
    description: "Place with B, then E to bind your respawn point.",
    icon: "bed",
    category: "placeable",
    maxStack: 5,
    weight: 1,
    placeable: { kind: "sleeping-bag", stage: 6 },
  },

  {
    id: "hands",
    meleeDamage: 6,
    name: "Hands",
    description: "Always available when your selected slot is empty.",
    icon: "hands",
    category: "tool",
    maxStack: 1,
    weight: 0,
    cooldown: 0.65,
    damage: { tree: 12, rock: 10, bush: 20 },
  },
  {
    id: "wood",
    name: "Wood",
    description: "Fresh timber. A foundation for tools and camp supplies.",
    icon: "wood",
    category: "resource",
    maxStack: 200,
    weight: 0.2,
  },
  {
    id: "stone",
    name: "Stone",
    description: "Rough stone for durable tools and a sheltered fire.",
    icon: "stone",
    category: "resource",
    maxStack: 100,
    weight: 0.5,
  },
  {
    id: "fiber",
    name: "Fiber",
    description: "Plant fibers gathered from the bushes of this world.",
    icon: "fiber",
    category: "resource",
    maxStack: 200,
    weight: 0.02,
  },
  {
    id: "stone-axe",
    meleeDamage: 18,
    name: "Stone Axe",
    description: "A flaked stone edge. Efficient at harvesting wood.",
    icon: "axe",
    category: "tool",
    maxStack: 1,
    weight: 1.5,
    durability: 80,
    cooldown: 0.55,
    damage: { tree: 40, rock: 8, bush: 30 },
    equipment: { model: "axe", wearPerHit: 1 },
  },
  {
    id: "stone-pickaxe",
    meleeDamage: 14,
    name: "Stone Pickaxe",
    description: "A stone pick for breaking boulders into usable stone.",
    icon: "pickaxe",
    category: "tool",
    maxStack: 1,
    weight: 2,
    durability: 100,
    cooldown: 0.6,
    damage: { tree: 10, rock: 50, bush: 10 },
    equipment: { model: "pickaxe", wearPerHit: 1 },
  },
  {
    id: "wooden-club",
    name: "Wooden Club",
    description: "A sturdy wooden weapon. A reliable melee weapon for hunting.",
    icon: "club",
    category: "tool",
    maxStack: 1,
    weight: 1.2,
    durability: 60,
    cooldown: 0.6,
    damage: { tree: 16, rock: 4, bush: 15 },
    equipment: { model: "club", wearPerHit: 1, melee: 18 },
  },
  {
    id: "campfire",
    name: "Campfire",
    description:
      "Press B to place on level ground or a deck. E manages fuel and cooking.",
    icon: "campfire",
    category: "placeable",
    maxStack: 5,
    weight: 3,
    placeable: { kind: "campfire", stage: 5 },
  },
  {
    id: "wooden-storage-box",
    name: "Wooden Storage Box",
    description:
      "Press B to place on level ground or a deck. E opens its 18 storage slots.",
    icon: "box",
    category: "placeable",
    maxStack: 5,
    weight: 4,
    placeable: { kind: "storage", stage: 5 },
  },
  {
    id: "fiber-rope",
    name: "Fiber Rope",
    description: "Twisted plant fiber, ready for future survival recipes.",
    icon: "rope",
    category: "resource",
    maxStack: 50,
    weight: 0.1,
  },
];
for (const d of definitions) itemRegistry.register(d);

for (const [id, name] of Object.entries({
  "copper-ingot": "Copper Ingot",
  "tin-ingot": "Tin Ingot",
  "bronze-ingot": "Bronze Ingot",
  "iron-ingot": "Iron Ingot",
  charcoal: "Charcoal",
}))
  itemRegistry.register({
    id,
    name,
    description:
      id === "charcoal"
        ? "Kiln fuel for the furnace."
        : "Refined metal for forging and equipment.",
    icon: id === "charcoal" ? "stone" : "crystal",
    category: "resource",
    maxStack: 100,
    weight: 0.4,
  });
for (const [id, name] of Object.entries({
  workbench: "Workbench",
  furnace: "Furnace",
  forge: "Forge",
  "charcoal-kiln": "Charcoal Kiln",
  "repair-station": "Repair Station",
}))
  itemRegistry.register({
    id,
    name,
    description: "Place with B. Press E nearby to open the crafting station.",
    icon: id === "furnace" || id === "charcoal-kiln" ? "campfire" : "box",
    category: "placeable",
    maxStack: 5,
    weight: 5,
    placeable: { kind: "station", stage: 13 },
  });
for (const metal of ["bronze", "iron"])
  for (const tool of ["axe", "pickaxe", "sword", "spear"] as const) {
    const id = metal + "-" + tool;
    if (itemRegistry.get(id) || (metal === "bronze" && tool === "spear"))
      continue;
    const tier = metal === "iron" ? 3 : 2;
    itemRegistry.register({
      id,
      name:
        metal[0].toUpperCase() +
        metal.slice(1) +
        " " +
        tool[0].toUpperCase() +
        tool.slice(1),
      description:
        "Forged equipment. Upgrade to level 4 or repair at a station.",
      icon: tool,
      category: "tool",
      maxStack: 1,
      weight: 2,
      durability: tier * 100,
      miningTier: tier,
      cooldown: 0.6,
      damage: {
        tree: tool === "axe" ? 35 + tier * 20 : 10,
        rock: tool === "pickaxe" ? 35 + tier * 25 : 5,
        bush: 25,
      },
      equipment: { model: tool, wearPerHit: 1, melee: 20 + tier * 8 },
    });
  }
for (const [id, slot] of [
  ["bronze-chestplate", "chest"],
  ["iron-helmet", "head"],
  ["iron-chestplate", "chest"],
  ["iron-leggings", "legs"],
] as const) {
  const iron = id.startsWith("iron"),
    v = iron ? 0.45 : 0.35;
  itemRegistry.register({
    id,
    name: id
      .split("-")
      .map((s) => s[0].toUpperCase() + s.slice(1))
      .join(" "),
    description:
      "Forged armor. Equip in the matching armor slot. Supports upgrades and repair.",
    icon: slot === "head" ? "hood" : slot === "legs" ? "pants" : "armor",
    category: "armor",
    maxStack: 1,
    weight: 3,
    durability: iron ? 300 : 220,
    armor: {
      slot,
      mitigation: { blunt: v * 0.8, slashing: v, piercing: v * 0.9 },
    },
  });
}

itemRegistry.register({
  id: "fishing-rod",
  name: "Fishing Rod",
  description:
    "Hold LMB to charge a cast, release over water. Reel on a bite; release to ease tension. Requires line and bait per cast.",
  icon: "rod",
  category: "tool",
  maxStack: 1,
  weight: 1,
  durability: 120,
  equipment: { model: "rod", wearPerHit: 0 },
});
for (const [id, name] of [
  ["fishing-line", "Fishing Line"],
  ["fishing-bobber", "Fishing Bobber"],
  ["fishing-bait", "Fishing Bait"],
] as const)
  itemRegistry.register({
    id,
    name,
    description:
      "Fishing supplies. Each cast consumes one line and bait; the rod includes a reusable bobber.",
    icon: "rope",
    category: "resource",
    maxStack: 100,
    weight: 0.02,
  });
for (const id of [
  "raw-fish",
  "cooked-fish",
  "trout",
  "carp",
  "perch",
  "cod",
  "mackerel",
])
  itemRegistry.register({
    id,
    name: id
      .split("-")
      .map((s) => s[0].toUpperCase() + s.slice(1))
      .join(" "),
    description:
      id === "cooked-fish"
        ? "A safe, nourishing campfire meal."
        : "Fresh fish. Cook at a campfire before eating.",
    icon: "fish",
    category: "consumable",
    maxStack: 50,
    weight: 0.3,
  });
export const ITEMS = itemRegistry.lookup;
