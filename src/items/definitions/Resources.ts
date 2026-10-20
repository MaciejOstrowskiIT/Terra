import type { ItemDefinition } from "../ItemTypes";
import type { ItemRegistry } from "../ItemRegistry";

const definitions: ItemDefinition[] = [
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
      id: "fiber-rope",
      name: "Fiber Rope",
      description: "Twisted plant fiber, ready for future survival recipes.",
      icon: "rope",
      category: "resource",
      maxStack: 50,
      weight: 0.1,
    },
];

export function registerResources(registry: ItemRegistry): void {
  for (const definition of definitions) registry.register(definition);

  for (const [id, name] of Object.entries({
    "copper-ingot": "Copper Ingot",
    "tin-ingot": "Tin Ingot",
    "bronze-ingot": "Bronze Ingot",
    "iron-ingot": "Iron Ingot",
    charcoal: "Charcoal",
  }))
    registry.register({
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
}
