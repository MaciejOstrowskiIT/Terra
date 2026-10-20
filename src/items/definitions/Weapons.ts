import type { ItemDefinition } from "../ItemTypes";
import type { ItemRegistry } from "../ItemRegistry";

const definitions: ItemDefinition[] = [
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
];

export function registerWeapons(registry: ItemRegistry): void {
  for (const definition of definitions) registry.register(definition);
}
