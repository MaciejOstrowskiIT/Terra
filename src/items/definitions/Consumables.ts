import type { ItemDefinition } from "../ItemTypes";
import type { ItemRegistry } from "../ItemRegistry";

const definitions: ItemDefinition[] = [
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
];

export function registerConsumables(registry: ItemRegistry): void {
  for (const definition of definitions) registry.register(definition);
}
