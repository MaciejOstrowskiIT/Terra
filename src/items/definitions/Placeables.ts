import type { ItemDefinition } from "../ItemTypes";
import type { ItemRegistry } from "../ItemRegistry";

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
    equipment: {model: "torch", wearPerHit: 0},
    placeable: {kind: "torch", stage: 11},
  },
  {
    id: "sleeping-bag",
    name: "Sleeping bag",
    description: "Place with B, then E to bind your respawn point.",
    icon: "bed",
    category: "placeable",
    maxStack: 5,
    weight: 1,
    placeable: {kind: "sleeping-bag", stage: 6},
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
    placeable: {kind: "campfire", stage: 5},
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
    placeable: {kind: "storage", stage: 5},
  },
];

export function registerPlaceables(registry: ItemRegistry): void {
  for (const [ id, name ] of [ [ "wooden-boat", "Wooden Boat" ], [ "bicycle", "Bicycle" ] ]) registry.register({
    id,
    name,
    description: "Place with B, then approach and press E to ride.",
    icon: "box",
    category: "placeable",
    maxStack: 1,
    weight: id === "bicycle" ? 18 : 30,
    placeable: {kind: "vehicle", stage: 19}
  });
  for (const definition of definitions) registry.register(definition);

  registry.register({
    id: "helicopter",
    name: "Light Helicopter",
    description: "Place with B, then press E to board.",
    icon: "box",
    category: "placeable",
    maxStack: 1,
    weight: 30,
    placeable: { kind: "vehicle", stage: 19 },
  });

  for (const [ id, name ] of Object.entries({
    workbench: "Workbench",
    furnace: "Furnace",
    forge: "Forge",
    "charcoal-kiln": "Charcoal Kiln",
    "repair-station": "Repair Station",
  }))
    registry.register({
      id,
      name,
      description: "Place with B. Press E nearby to open the crafting station.",
      icon: id === "furnace" || id === "charcoal-kiln" ? "campfire" : "box",
      category: "placeable",
      maxStack: 5,
      weight: 5,
      placeable: {kind: "station", stage: 13},
    });
}
