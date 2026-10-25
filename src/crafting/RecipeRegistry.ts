import { DefinitionRegistry } from "../mods/DefinitionRegistry";
export interface CraftingRecipe {
  id: string;
  name: string;
  category: "tools" | "camp" | "materials" | "armor";
  ingredients: {
    itemId: string;
    quantity: number;
  }[];
  output: {
    itemId: string;
    quantity: number;
  };
  craftTime: number;
  station: string;
  stationTier?: number;
  technology?: string;
  prerequisites?: string[];
}
export class RecipeRegistry extends DefinitionRegistry<CraftingRecipe> {
  override register(r: CraftingRecipe): void {
    if (
      r.craftTime <= 0 ||
      r.ingredients.some(
        (i) => !Number.isSafeInteger(i.quantity) || i.quantity <= 0,
      )
    )
      throw new Error("Invalid recipe");
    super.register(r);
  }
}
export const recipeRegistry = new RecipeRegistry();
const define = (
  id: string,
  name: string,
  category: CraftingRecipe["category"],
  ingredients: Record<string, number>,
  craftTime: number,
) =>
  recipeRegistry.register({
    id,
    name,
    category,
    ingredients: Object.entries(ingredients).map(([itemId, quantity]) => ({
      itemId,
      quantity,
    })),
    output: { itemId: id, quantity: 1 },
    craftTime,
    station: "none",
  });
define("stone-axe", "Stone Axe", "tools", { wood: 5, stone: 5 }, 3);
define("torch", "Torch", "camp", { wood: 3, fiber: 2 }, 2);
define(
  "reinforced-pickaxe",
  "Reinforced Stone Pickaxe",
  "tools",
  { wood: 8, stone: 16, "fiber-rope": 3 },
  6,
);
define("stone-pickaxe", "Stone Pickaxe", "tools", { wood: 5, stone: 8 }, 4);
define("wooden-club", "Wooden Club", "tools", { wood: 8 }, 2);
define("campfire", "Campfire", "camp", { stone: 10, wood: 5 }, 5);
define("wooden-storage-box", "Wooden Storage Box", "camp", { wood: 20 }, 5);
define("fiber-rope", "Fiber Rope", "materials", { fiber: 5 }, 2);
define("fishing-line", "Fishing Line", "materials", { fiber: 3 }, 2);
define("fishing-bobber", "Fishing Bobber", "materials", { wood: 1 }, 1);
define("fishing-bait", "Fishing Bait", "materials", { "edible-greens": 1 }, 1);
define(
  "fishing-rod",
  "Fishing Rod",
  "tools",
  { wood: 8, "fiber-rope": 2, "fishing-bobber": 1 },
  4,
);

define(
  "sleeping-bag",
  "Sleeping bag",
  "camp",
  { fiber: 20, "fiber-rope": 2 },
  6,
);
define(
  "water-container",
  "Water flask",
  "camp",
  { fiber: 10, "fiber-rope": 1 },
  3,
);

define(
  "stone-spear",
  "Stone Spear",
  "tools",
  { wood: 8, stone: 5, "fiber-rope": 1 },
  4,
);
define("wooden-bow", "Wooden Bow", "tools", { wood: 12, "fiber-rope": 3 }, 6);
recipeRegistry.register({
  id: "wooden-arrow",
  name: "Wooden Arrows",
  category: "materials",
  ingredients: [
    { itemId: "wood", quantity: 2 },
    { itemId: "fiber", quantity: 1 },
  ],
  output: { itemId: "wooden-arrow", quantity: 5 },
  craftTime: 2,
  station: "none",
});
recipeRegistry.register({
  id: "stone-arrow",
  name: "Stone Arrows",
  category: "materials",
  ingredients: [
    { itemId: "wood", quantity: 2 },
    { itemId: "stone", quantity: 2 },
    { itemId: "fiber", quantity: 1 },
  ],
  output: { itemId: "stone-arrow", quantity: 5 },
  craftTime: 3,
  station: "none",
});
define(
  "leather-hood",
  "Leather Hood",
  "armor",
  { leather: 2, "rabbit-fur": 1, fiber: 5 },
  4,
);
define(
  "leather-chestpiece",
  "Leather Chestpiece",
  "armor",
  { leather: 5, "deer-hide": 2, "fiber-rope": 2 },
  6,
);
define(
  "leather-pants",
  "Leather Pants",
  "armor",
  { leather: 3, "deer-hide": 1, "fiber-rope": 1 },
  5,
);

// Stage 13 keeps existing IDs and lets old in-flight reservations finish normally.
const advanced = (
  id: string,
  ingredients: Record<string, number>,
  station = "none",
  technology = "terra:primitive",
  stationTier = 0,
  time = 5,
  output = id,
  quantity = 1,
) =>
  recipeRegistry.register({
    id,
    name: output
      .split("-")
      .map((s) => s[0].toUpperCase() + s.slice(1))
      .join(" "),
    category:
      output.includes("ingot") || output === "charcoal"
        ? "materials"
        : output.includes("axe") ||
            output.includes("sword") ||
            output.includes("spear")
          ? "tools"
          : output.includes("plate") ||
              output.includes("helmet") ||
              output.includes("leggings")
            ? "armor"
            : "camp",
    ingredients: Object.entries(ingredients).map(([itemId, quantity]) => ({
      itemId,
      quantity,
    })),
    output: { itemId: output, quantity },
    craftTime: time,
    station,
    technology,
    stationTier,
  });
advanced("workbench", { wood: 20, fiber: 5 });
advanced("furnace", { stone: 30, wood: 15 });
advanced("charcoal-kiln", { stone: 15, wood: 20 });
advanced(
  "forge",
  { "copper-ingot": 6, "tin-ingot": 2, stone: 20, wood: 15 },
  "terra:workbench",
  "terra:bronze-age",
  1,
  8,
);
advanced(
  "repair-station",
  { wood: 15, stone: 10, "fiber-rope": 2 },
  "terra:workbench",
  "terra:workshop",
  1,
);
advanced(
  "smelt-copper",
  { "copper-ore": 1 },
  "terra:furnace",
  "terra:workshop",
  1,
  12,
  "copper-ingot",
);
advanced(
  "smelt-tin",
  { "tin-ore": 1 },
  "terra:furnace",
  "terra:workshop",
  1,
  10,
  "tin-ingot",
);
advanced(
  "smelt-iron",
  { "iron-ore": 1 },
  "terra:furnace",
  "terra:iron-age",
  1,
  18,
  "iron-ingot",
);
advanced(
  "make-charcoal",
  { wood: 1 },
  "terra:charcoal-kiln",
  "terra:primitive",
  0,
  8,
  "charcoal",
);
advanced(
  "bronze-ingot",
  { "copper-ingot": 2, "tin-ingot": 1 },
  "terra:forge",
  "terra:bronze-age",
  2,
  8,
  "bronze-ingot",
  3,
);
for (const metal of ["bronze", "iron"])
  for (const tool of ["axe", "pickaxe", "sword", "spear"]) {
    const id = metal + "-" + tool;
    if (metal === "bronze" && tool === "spear") continue;
    advanced(
      id,
      {
        [metal + "-ingot"]: tool === "sword" ? 5 : 4,
        wood: 4,
        "fiber-rope": 1,
      },
      "terra:forge",
      metal === "iron" ? "terra:iron-age" : "terra:bronze-age",
      metal === "iron" ? 3 : 2,
      8,
    );
  }
for (const id of [
  "bronze-chestplate",
  "iron-helmet",
  "iron-chestplate",
  "iron-leggings",
])
  advanced(
    id,
    {
      [id.startsWith("iron") ? "iron-ingot" : "bronze-ingot"]: id.includes(
        "chest",
      )
        ? 8
        : 5,
      leather: 3,
      "fiber-rope": 2,
    },
    "terra:forge",
    id.startsWith("iron") ? "terra:iron-age" : "terra:bronze-age",
    id.startsWith("iron") ? 3 : 2,
    10,
  );
recipeRegistry.replaceAll(
  recipeRegistry
    .all()
    .map((r) =>
      ["reinforced-pickaxe", "wooden-bow"].includes(r.id)
        ? {
            ...r,
            station: "terra:workbench",
            stationTier: 1,
            technology: "terra:workshop",
          }
        : r,
    ),
);

define("wooden-boat", "Wooden Boat", "camp", { wood: 60, "fiber-rope": 8 }, 15);
define("bicycle", "Bicycle", "tools", { "iron-ingot": 12, wood: 8, "fiber-rope": 4 }, 20);
