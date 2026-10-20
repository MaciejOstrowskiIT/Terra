import type { ItemDefinition } from "../ItemTypes";
import type { ItemRegistry } from "../ItemRegistry";

const definitions: ItemDefinition[] = [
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
];

export function registerTools(registry: ItemRegistry): void {
  for (const definition of definitions) registry.register(definition);

  for (const metal of ["bronze", "iron"])
    for (const tool of ["axe", "pickaxe", "sword", "spear"] as const) {
      const id = metal + "-" + tool;
      if (
        id === "iron-sword" ||
        registry.get(id) ||
        (metal === "bronze" && tool === "spear")
      )
        continue;
      const tier = metal === "iron" ? 3 : 2;
      registry.register({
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
}
