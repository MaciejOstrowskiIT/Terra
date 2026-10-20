import type { ItemDefinition } from "../ItemTypes";
import type { ItemRegistry } from "../ItemRegistry";

const definitions: ItemDefinition[] = [
];

export function registerFishing(registry: ItemRegistry): void {
  for (const definition of definitions) registry.register(definition);

  registry.register({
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
    registry.register({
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
    registry.register({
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
}
