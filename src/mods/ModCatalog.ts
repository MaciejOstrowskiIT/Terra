import { vehicleRegistry, validVehicle } from "../vehicles/VehicleRegistry";
import {
  stationRegistry,
  fuelRegistry,
  technologyRegistry,
  upgradeRegistry,
  repairRegistry,
} from "../crafting/StationRegistry";
import {
  fishRegistry,
  rodRegistry,
  baitRegistry,
} from "../fishing/FishingRegistry";
import {
  riverSettings,
  waterBiomes,
  waterPresets,
  configureWaterDefinitions,
} from "../water/WaterDefinitions";
import {
  buildingRegistry,
  syncStationBuildings,
  syncVehicleBuildings,
} from "../building/BuildingRegistry";
import { itemRegistry } from "../items/ItemRegistry";
import { recipeRegistry } from "../crafting/RecipeRegistry";
import { weaponRegistry } from "../combat/WeaponRegistry";
import { animalRegistry } from "../wildlife/AnimalRegistry";
import { CONSUMABLES } from "../survival/ConsumableEffects";
import { COOKING_RECIPES } from "../survival/CookingRecipes";
import { EFFECTS } from "../survival/StatusEffects";
import { conditions, weatherDefinitions } from "../weather/WeatherState";
import { freezeDefinition } from "./DefinitionRegistry";
import { checkedJson } from "./ModSession";
import type { DefinitionKind, ModCatalog } from "./ModTypes";
import {
  skillRegistry,
  perkRegistry,
  progressionModifiers,
  validateProgressionDefinitions,
  attributeKeys,
} from "../progression/ProgressionRegistry";

export const definitionKinds: DefinitionKind[] = [
  "skills",
  "perks",
  "progressionModifiers",
  "vehicles",
  "items",
  "recipes",
  "weapons",
  "consumables",
  "animals",
  "weather",
  "stations",
  "fuels",
  "technologies",
  "upgrades",
  "repairs",
  "buildings",
  "fish",
  "rods",
  "baits",
  "rivers",
  "waterBiomes",
  "waterMaterials",
];
export const contentId = /^[a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)?$/;
const toRecord = <T extends { id: string }>(all: T[]): Record<string, T> =>
  Object.fromEntries(all.map((d) => [d.id, structuredClone(d)]));
const builtinCooking = structuredClone(COOKING_RECIPES);
export function captureCatalog(): ModCatalog {
  return {
    vehicles: toRecord(vehicleRegistry.all()),
    skills: toRecord(skillRegistry.all()),
    perks: toRecord(perkRegistry.all()),
    progressionModifiers: toRecord(progressionModifiers.all()),
    fish: toRecord(fishRegistry.all()),
    rods: toRecord(rodRegistry.all()),
    baits: toRecord(baitRegistry.all()),
    rivers: toRecord(riverSettings.all()),
    waterBiomes: toRecord(waterBiomes.all()),
    waterMaterials: toRecord(waterPresets.all()),
    buildings: toRecord(
      buildingRegistry
        .all()
        .filter(
          (d) => !stationRegistry.get(d.id),
        ) as import("../building/BuildingRegistry").BuildingDefinition[],
    ),
    stations: toRecord(stationRegistry.all()),
    fuels: toRecord(fuelRegistry.all()),
    technologies: toRecord(technologyRegistry.all()),
    upgrades: toRecord(upgradeRegistry.all()),
    repairs: toRecord(repairRegistry.all()),
    items: toRecord(itemRegistry.all()),
    recipes: toRecord(recipeRegistry.all()),
    weapons: toRecord(weaponRegistry.all()),
    animals: toRecord(animalRegistry.all()),
    consumables: toRecord(
      Object.entries(CONSUMABLES).map(([id, d]) => ({
        id,
        ...structuredClone(d),
      })),
    ),
    weather: toRecord(
      conditions.map((id) => ({
        id,
        ...structuredClone(weatherDefinitions[id]),
      })),
    ),
  };
}
export function commitCatalog(catalog: ModCatalog): void {
  vehicleRegistry.replaceAll(Object.values(catalog.vehicles));
  skillRegistry.replaceAll(Object.values(catalog.skills));
  perkRegistry.replaceAll(Object.values(catalog.perks));
  progressionModifiers.replaceAll(Object.values(catalog.progressionModifiers));
  fishRegistry.replaceAll(Object.values(catalog.fish));
  rodRegistry.replaceAll(Object.values(catalog.rods));
  baitRegistry.replaceAll(Object.values(catalog.baits));
  riverSettings.replaceAll(Object.values(catalog.rivers));
  waterBiomes.replaceAll(Object.values(catalog.waterBiomes));
  waterPresets.replaceAll(Object.values(catalog.waterMaterials));
  configureWaterDefinitions();
  for (const id of Object.keys(COOKING_RECIPES)) delete COOKING_RECIPES[id];
  Object.assign(COOKING_RECIPES, structuredClone(builtinCooking));
  for (const fish of Object.values(catalog.fish))
    COOKING_RECIPES[fish.itemId] ??= {
      input: fish.itemId,
      output: "cooked-fish",
      label: "Cook " + fish.name,
      duration: 300,
    };
  buildingRegistry.replaceAll(Object.values(catalog.buildings));
  stationRegistry.replaceAll(Object.values(catalog.stations));
  fuelRegistry.replaceAll(Object.values(catalog.fuels));
  technologyRegistry.replaceAll(Object.values(catalog.technologies));
  upgradeRegistry.replaceAll(Object.values(catalog.upgrades));
  repairRegistry.replaceAll(Object.values(catalog.repairs));
  syncStationBuildings();
  itemRegistry.replaceAll(Object.values(catalog.items));
  syncVehicleBuildings();
  recipeRegistry.replaceAll(Object.values(catalog.recipes));
  weaponRegistry.replaceAll(Object.values(catalog.weapons));
  animalRegistry.replaceAll(Object.values(catalog.animals));
  for (const key of Object.keys(CONSUMABLES)) delete CONSUMABLES[key];
  for (const { id, ...definition } of Object.values(catalog.consumables))
    CONSUMABLES[id] = freezeDefinition(structuredClone(definition));
  for (const { id, ...definition } of Object.values(catalog.weather))
    weatherDefinitions[id] = freezeDefinition(structuredClone(definition));
}

function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
const number = (v: unknown, min = 0, max = 1e5): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const integer = (v: unknown, min = 1, max = 1e5): v is number =>
  number(v, min, max) && Number.isSafeInteger(v);
const label = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= 1000 &&
  !/[<>"\u0000-\u001f]/.test(v);
const enumValue = (v: unknown, values: readonly unknown[]): boolean =>
  values.includes(v);
const keys = (v: object, allowed: string[]): boolean =>
  Object.keys(v).every((k) => allowed.includes(k));
const damageKeys = ["blunt", "slashing", "piercing"];

/** Validate the final graph of references before any live definition is changed. */
export function validateCatalog(c: ModCatalog): void {
  for (const d of Object.values(c.vehicles)) assert(validVehicle(d), "Invalid vehicle " + d.id);
  validateProgressionDefinitions(
    Object.values(c.skills),
    Object.values(c.perks),
    Object.values(c.progressionModifiers),
  );
  for (const d of Object.values(c.fish)) {
    const error = "Invalid fish " + d.id;
    assert(
      keys(d, [
        "id",
        "name",
        "itemId",
        "waterTypes",
        "minDepth",
        "maxDepth",
        "temperature",
        "rarity",
        "bite",
        "resistance",
        "dawnBonus",
        "rainBonus",
        "baits",
      ]) &&
        label(d.name) &&
        c.items[d.itemId]?.category === "consumable" &&
        Array.isArray(d.waterTypes) &&
        d.waterTypes.length > 0 &&
        d.waterTypes.every((t) =>
          ["river", "lake", "ocean", "cave"].includes(t),
        ) &&
        number(d.minDepth, 0, 200) &&
        number(d.maxDepth, d.minDepth, 1000) &&
        Array.isArray(d.temperature) &&
        d.temperature.length === 2 &&
        d.temperature.every((t) => number(t, -40, 60)) &&
        d.temperature[0] <= d.temperature[1] &&
        number(d.rarity, 0.01, 10) &&
        number(d.bite, 0.01, 10) &&
        number(d.resistance, 0.1, 1) &&
        number(d.dawnBonus, 0.1, 5) &&
        number(d.rainBonus, 0.1, 5) &&
        Array.isArray(d.baits) &&
        d.baits.every((id) => c.baits[id]),
      error,
    );
  }
  for (const d of Object.values(c.rods))
    assert(
      keys(d, ["id", "itemId", "range", "chargeTime", "strength", "wear"]) &&
        c.items[d.itemId]?.equipment?.model === "rod" &&
        c.items[d.itemId]?.durability &&
        number(d.range, 3, 40) &&
        number(d.chargeTime, 0.2, 5) &&
        number(d.strength, 0.5, 2) &&
        number(d.wear, 0.1, 10),
      "Invalid fishing rod " + d.id,
    );
  for (const d of Object.values(c.baits))
    assert(
      keys(d, ["id", "itemId", "biteMultiplier", "species"]) &&
        c.items[d.itemId]?.category === "resource" &&
        number(d.biteMultiplier, 0.1, 5) &&
        Array.isArray(d.species) &&
        d.species.every((id) => c.fish[id]),
      "Invalid bait " + d.id,
    );
  for (const d of Object.values(c.rivers))
    assert(
      keys(d, [
        "id",
        "minWidth",
        "maxWidth",
        "depthScale",
        "bankWidth",
        "meander",
        "flowScale",
      ]) &&
        number(d.minWidth, 1.5, 40) &&
        number(d.maxWidth, d.minWidth, 40) &&
        number(d.depthScale, 0.2, 3) &&
        number(d.bankWidth, 2, 24) &&
        number(d.meander, 0, 2) &&
        number(d.flowScale, 0, 3),
      "Invalid river settings " + d.id,
    );
  for (const d of Object.values(c.waterBiomes))
    assert(
      keys(d, ["id", "waterType", "temperature", "clarity"]) &&
        enumValue(d.waterType, ["river", "lake", "ocean", "cave"]) &&
        number(d.temperature, -40, 60) &&
        number(d.clarity, 2, 60),
      "Invalid water biome " + d.id,
    );
  for (const d of Object.values(c.waterMaterials))
    assert(
      keys(d, ["id", "shallow", "deep", "foam", "opacity", "roughness"]) &&
        [d.shallow, d.deep, d.foam].every((v) => /^#[a-fA-F0-9]{6}$/.test(v)) &&
        number(d.opacity, 0.5, 1) &&
        number(d.roughness, 0.1, 1),
      "Invalid water material " + d.id,
    );
  for (const kind of definitionKinds)
    for (const [id, d] of Object.entries(c[kind])) {
      // A catalog can be larger than one mod's state limit; validate definitions individually.
      checkedJson(d);
      assert(
        d.id === id &&
          (kind === "weather"
            ? conditions.includes(id as never)
            : contentId.test(id)),
        `${kind}: invalid ID ${id}`,
      );
    }
  for (const d of Object.values(c.items)) {
    const error = `Invalid item ${d.id}`;
    assert(
      keys(d, [
        "id",
        "name",
        "description",
        "icon",
        "category",
        "maxStack",
        "weight",
        "attributes",
        "armor",
        "durability",
        "miningTier",
        "cooldown",
        "meleeDamage",
        "damage",
        "equipment",
        "placeable",
      ]),
      error,
    );
    assert(
      label(d.name) &&
        label(d.description) &&
        typeof d.icon === "string" &&
        /^[a-z-]+$/.test(d.icon),
      error,
    );
    assert(
      enumValue(d.category, [
        "tool",
        "resource",
        "consumable",
        "placeable",
        "armor",
      ]) &&
        integer(d.maxStack) &&
        number(d.weight),
      error,
    );
    if (d.durability !== undefined)
      assert(
        integer(d.durability) && d.maxStack === 1,
        `${error}: durability requires maxStack 1`,
      );
    if (d.cooldown !== undefined) assert(number(d.cooldown, 0.05, 60), error);
    if (d.attributes !== undefined)
      assert(
        Object.entries(d.attributes).every(
          ([key, value]) =>
            attributeKeys.includes(key as (typeof attributeKeys)[number]) &&
            number(
              value,
              0,
              ["health", "stamina", "oxygen"].includes(key) ? 1000 : 2,
            ),
        ),
        `${error}: invalid attribute bonus`,
      );
    if (d.meleeDamage !== undefined) assert(number(d.meleeDamage), error);
    if (d.miningTier !== undefined) assert(integer(d.miningTier, 0, 10), error);
    if (d.damage)
      assert(
        keys(d.damage, ["tree", "rock", "bush"]) &&
          ["tree", "rock", "bush"].every((k) =>
            number(d.damage![k as keyof typeof d.damage]),
          ),
        error,
      );
    if (d.equipment)
      assert(
        keys(d.equipment, ["model", "wearPerHit", "melee"]) &&
          enumValue(d.equipment.model, [
            "axe",
            "pickaxe",
            "club",
            "spear",
            "sword",
            "bow",
            "torch",
            "rod",
          ]) &&
          number(d.equipment.wearPerHit, 0, 1000) &&
          (d.equipment.melee === undefined || number(d.equipment.melee)),
        error,
      );
    if (d.armor)
      assert(
        keys(d.armor, ["slot", "mitigation"]) &&
          enumValue(d.armor.slot, ["head", "chest", "legs"]) &&
          d.maxStack === 1 &&
          keys(d.armor.mitigation, damageKeys) &&
          damageKeys.every((k) =>
            number(
              d.armor!.mitigation[k as keyof typeof d.armor.mitigation],
              0,
              0.8,
            ),
          ),
        error,
      );
    if (d.category === "armor")
      assert(
        d.armor && d.durability,
        `${error}: armor needs mitigation and durability`,
      );
    if (d.category === "consumable")
      assert(c.consumables[d.id], `${error}: missing consumable effect`);
    if (d.category === "tool")
      assert(
        d.id === "hands" ||
          (d.equipment &&
            (c.weapons[d.id] ||
              Object.values(c.rods).some((r) => r.itemId === d.id))),
        `${error}: tools need equipment and a weapon definition`,
      );
    if (d.equipment)
      assert(
        d.category === "tool" || d.category === "placeable",
        `${error}: equipment requires tool/placeable category`,
      );
    if (d.category === "placeable")
      assert(d.placeable, `${error}: missing building binding`);
    if (d.placeable?.kind === "station")
      assert(
        Object.values(c.stations).some((s) => s.itemId === d.id),
        `${error}: missing station binding`,
      );
    if (d.placeable)
      assert(
        d.category === "placeable",
        `${error}: building binding requires placeable category`,
      );
    if (d.placeable)
      assert(
        keys(d.placeable, ["kind", "stage"]) &&
          enumValue(d.placeable.kind, [
            "campfire",
            "storage",
            "sleeping-bag",
            "vehicle",
            "torch",
            "station",
          ]) &&
          enumValue(d.placeable.stage, [5, 6, 11, 13, 19]),
        error,
      );
  }
  for (const d of Object.values(c.recipes)) {
    const error = `Invalid recipe ${d.id}`;
    assert(
      keys(d, [
        "id",
        "name",
        "category",
        "ingredients",
        "output",
        "craftTime",
        "station",
        "stationTier",
        "technology",
        "prerequisites",
      ]) &&
        label(d.name) &&
        enumValue(d.category, ["tools", "camp", "materials", "armor"]) &&
        (d.station === "none" || Object.hasOwn(c.stations, d.station)) &&
        number(d.craftTime, 0.05, 86400),
      `${error}: unknown station`,
    );
    assert(
      Array.isArray(d.ingredients) &&
        d.ingredients.length > 0 &&
        d.ingredients.length <= 32 &&
        new Set(d.ingredients.map((i) => i.itemId)).size ===
          d.ingredients.length,
      error,
    );
    for (const ingredient of [...d.ingredients, d.output])
      assert(
        ingredient &&
          keys(ingredient, ["itemId", "quantity"]) &&
          Object.hasOwn(c.items, ingredient.itemId) &&
          integer(ingredient.quantity),
        `${error}: unknown item or invalid quantity`,
      );
  }
  const costs = (v: unknown): boolean =>
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= 32 &&
    new Set(v.map((a) => a.itemId)).size === v.length &&
    v.every(
      (a) => a && Object.hasOwn(c.items, a.itemId) && integer(a.quantity),
    );
  const vector = (v: unknown, length = 3) =>
    Array.isArray(v) &&
    v.length === length &&
    v.every((n) => number(n, -16, 16));
  const socketTypes = [
    "foundation-edge",
    "wall-base",
    "wall-side",
    "wall-stack",
    "upper-edge",
    "corner",
    "pillar-top",
    "stairs-top",
    "deck-edge",
    "door-opening",
    "hatch-opening",
    "ladder-mount",
    "ladder-top",
    "stairs-opening",
  ];
  for (const d of Object.values(c.buildings)) {
    const error = "Invalid building " + d.id;
    assert(!d.vehicle || !!c.vehicles[d.vehicle], error + ": unknown vehicle");
    assert(
      keys(d, [
        "id",
        "name",
        "icon",
        "description",
        "health",
        "costs",
        "refund",
        "itemId",
        "containerSlots",
        "vehicle",
        "hidden",
        "terrain",
        "foundation",
        "footprint",
        "sockets",
        "connectors",
        "collisions",
        "model",
        "category",
        "opening",
        "hinge",
        "climb",
      ]) &&
        label(d.name) &&
        label(d.description) &&
        label(d.icon) &&
        number(d.health, 1, 1e6) &&
        !c.stations[d.id],
      error,
    );
    assert(
      Array.isArray(d.costs) &&
        (!d.costs.length || costs(d.costs)) &&
        Array.isArray(d.refund) &&
        (!d.refund.length || costs(d.refund)) &&
        typeof d.terrain === "boolean" &&
        typeof d.foundation === "boolean" &&
        (d.hidden === undefined || typeof d.hidden === "boolean") &&
        (!d.itemId || c.items[d.itemId]) &&
        (d.containerSlots === undefined || integer(d.containerSlots, 1, 40)),
      error,
    );
    assert(
      Array.isArray(d.footprint) &&
        d.footprint.length >= 3 &&
        d.footprint.length <= 16 &&
        d.footprint.every((v) => vector(v, 2)),
      error,
    );
    assert(
      Array.isArray(d.sockets) &&
        d.sockets.length <= 64 &&
        new Set(d.sockets.map((s) => s.id)).size === d.sockets.length &&
        d.sockets.every(
          (s) =>
            keys(s, ["id", "type", "position", "yaw"]) &&
            label(s.id) &&
            socketTypes.includes(s.type) &&
            vector(s.position) &&
            number(s.yaw, -Math.PI * 2, Math.PI * 2),
        ),
      error,
    );
    assert(
      Array.isArray(d.connectors) &&
        d.connectors.length <= 64 &&
        new Set(d.connectors.map((s) => s.id)).size === d.connectors.length &&
        d.connectors.every(
          (s) =>
            keys(s, [
              "id",
              "target",
              "position",
              "yaw",
              "opposite",
              "rotationStep",
            ]) &&
            label(s.id) &&
            socketTypes.includes(s.target) &&
            vector(s.position) &&
            number(s.yaw, -Math.PI * 2, Math.PI * 2) &&
            typeof s.opposite === "boolean" &&
            (s.rotationStep === undefined ||
              number(s.rotationStep, 0.01, Math.PI * 2)),
        ),
      error,
    );
    assert(
      Array.isArray(d.collisions) &&
        d.collisions.length > 0 &&
        d.collisions.length <= 32 &&
        d.collisions.every(
          (s) =>
            keys(s, ["half", "center", "pitch", "kind"]) &&
            vector(s.half) &&
            s.half.every((n) => n > 0.005) &&
            vector(s.center) &&
            (s.pitch === undefined || number(s.pitch, -Math.PI, Math.PI)) &&
            (s.kind === undefined ||
              enumValue(s.kind, ["triangle", "door", "roof", "stairs"])),
        ),
      error,
    );
    assert(
      d.model === undefined
        ? !d.id.includes(":")
        : enumValue(d.model, [
            "floor",
            "wall",
            "doorway",
            "door",
            "roof",
            "stairs",
            "pillar",
            "hatch-frame",
            "hatch",
            "ladder",
            "stair-opening",
          ]),
      error,
    );
    assert(
      d.category === undefined ||
        enumValue(d.category, [
          "Floors",
          "Vertical Access",
          "Doors & Hatches",
          "Structures",
        ]),
      error,
    );
    if (d.opening) {
      const o = d.opening;
      assert(
        keys(o, ["width", "depth", "center"]) &&
          number(o.width, 0.9, 2.9) &&
          number(o.depth, 0.9, 3) &&
          vector(o.center, 2) &&
          Math.abs(o.center[0]) + o.width / 2 <= 1.50001 &&
          Math.abs(o.center[1]) + o.depth / 2 <= 1.50001,
        error,
      );
    }
    if (d.hinge)
      assert(
        keys(d.hinge, ["pivot", "axis", "angle"]) &&
          vector(d.hinge.pivot) &&
          enumValue(d.hinge.axis, ["x", "y"]) &&
          number(d.hinge.angle, 0.1, Math.PI),
        error,
      );
    if (d.climb) {
      const l = d.climb;
      assert(
        keys(l, [
          "height",
          "width",
          "offset",
          "speed",
          "stamina",
          "reach",
          "topExit",
          "bottomExit",
        ]) &&
          number(l.height, 1, 6) &&
          number(l.width, 0.75, 1.4) &&
          vector(l.offset) &&
          number(l.speed, 0.25, 5) &&
          number(l.stamina, 0, 30) &&
          number(l.reach, 0.5, 2.5) &&
          vector(l.topExit) &&
          vector(l.bottomExit) &&
          Math.abs(l.topExit[1] - l.offset[1] - l.height) < 0.1 &&
          Math.abs(l.bottomExit[1] - l.offset[1]) < 0.1,
        error,
      );
    }
    assert(
      !["hatch-frame", "stair-opening"].includes(d.model ?? d.id) || d.opening,
      error,
    );
    assert((d.model ?? d.id) !== "ladder" || d.climb, error);
    assert((d.model ?? d.id) !== "hatch" || d.hinge, error);
  }
  for (const d of Object.values(c.stations)) {
    const error = "Invalid station " + d.id;
    assert(
      d.id.includes(":") &&
        keys(d, [
          "id",
          "name",
          "itemId",
          "tier",
          "recipes",
          "fuels",
          "fuelRate",
          "inputSlots",
          "outputSlots",
          "speed",
          "maxLevel",
          "interactionRange",
          "model",
          "colliders",
          "upgradeCosts",
        ]) &&
        label(d.name) &&
        c.items[d.itemId]?.placeable?.kind === "station",
      error,
    );
    assert(
      integer(d.tier, 0, 10) &&
        integer(d.inputSlots, 1, 16) &&
        integer(d.outputSlots, 1, 16) &&
        d.inputSlots + d.outputSlots + 1 <= 36 &&
        number(d.speed, 0.1, 20) &&
        integer(d.maxLevel, 1, 4) &&
        number(d.fuelRate, 0.01, 10) &&
        number(d.interactionRange, 1, 3) &&
        enumValue(d.model, [
          "workbench",
          "furnace",
          "forge",
          "kiln",
          "repair",
        ]) &&
        costs(d.upgradeCosts),
      error,
    );
    assert(
      Array.isArray(d.recipes) &&
        d.recipes.length > 0 &&
        d.recipes.every((r) => r === "*" || c.recipes[r]?.station === d.id) &&
        Array.isArray(d.fuels) &&
        d.fuels.every((f) => c.fuels[f]?.stations.includes(d.id)),
      error,
    );
    assert(
      Array.isArray(d.colliders) &&
        d.colliders.length > 0 &&
        d.colliders.length <= 16 &&
        d.colliders.every(
          (s) =>
            keys(s, ["half", "center", "pitch"]) &&
            Array.isArray(s.half) &&
            s.half.length === 3 &&
            s.half.every((v) => number(v, 0.02, 3)) &&
            Array.isArray(s.center) &&
            s.center.length === 3 &&
            s.center.every((v) => number(v, -3, 3)) &&
            (s.pitch === undefined || number(s.pitch, -Math.PI, Math.PI)),
        ),
      error,
    );
  }
  for (const d of Object.values(c.fuels))
    assert(
      keys(d, [
        "id",
        "itemId",
        "energy",
        "duration",
        "stations",
        "temperature",
      ]) &&
        c.items[d.itemId] &&
        number(d.energy, 0.01, 1e5) &&
        number(d.duration, 0.1, 86400) &&
        (d.temperature === undefined || number(d.temperature, 20, 2000)) &&
        Array.isArray(d.stations) &&
        d.stations.length > 0 &&
        d.stations.every((s) => c.stations[s]),
      "Invalid fuel " + d.id,
    );
  for (const d of Object.values(c.technologies))
    assert(
      keys(d, [
        "id",
        "name",
        "tier",
        "prerequisites",
        "discover",
        "station",
        "stationLevel",
      ]) &&
        label(d.name) &&
        integer(d.tier, 0, 10) &&
        Array.isArray(d.prerequisites) &&
        d.prerequisites.every((p) => c.technologies[p]) &&
        Array.isArray(d.discover) &&
        d.discover.every((i) => c.items[i]) &&
        (!d.station ||
          (c.stations[d.station] && integer(d.stationLevel ?? 1, 1, 4))),
      "Invalid technology " + d.id,
    );
  for (const d of Object.values(c.upgrades))
    assert(
      keys(d, [
        "id",
        "items",
        "station",
        "stationTier",
        "maxLevel",
        "costs",
        "damage",
        "harvest",
        "durability",
        "armor",
      ]) &&
        Array.isArray(d.items) &&
        d.items.length > 0 &&
        d.items.every((i) => c.items[i]?.durability) &&
        c.stations[d.station] &&
        integer(d.stationTier, 0, 10) &&
        integer(d.maxLevel, 1, 4) &&
        costs(d.costs) &&
        [d.damage, d.harvest, d.durability, d.armor].every((v) =>
          number(v, 0, 2),
        ),
      "Invalid upgrade " + d.id,
    );
  for (const d of Object.values(c.repairs))
    assert(
      keys(d, ["id", "items", "stations", "costs", "partial"]) &&
        Array.isArray(d.items) &&
        d.items.length > 0 &&
        d.items.every((i) => c.items[i]?.durability) &&
        Array.isArray(d.stations) &&
        d.stations.length > 0 &&
        d.stations.every((s) => c.stations[s]) &&
        costs(d.costs) &&
        typeof d.partial === "boolean",
      "Invalid repair " + d.id,
    );
  const visiting = new Set<string>(),
    visited = new Set<string>();
  const visit = (id: string) => {
    assert(!visiting.has(id), "Technology prerequisite cycle: " + id);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const p of c.technologies[id].prerequisites) visit(p);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of Object.keys(c.technologies)) visit(id);
  for (const r of Object.values(c.recipes)) {
    assert(
      r.stationTier === undefined || integer(r.stationTier, 0, 10),
      "Invalid recipe station tier",
    );
    assert(
      !r.technology || c.technologies[r.technology],
      "Unknown recipe technology",
    );
    assert(
      r.prerequisites === undefined ||
        (Array.isArray(r.prerequisites) &&
          r.prerequisites.every((p) => c.recipes[p])),
      "Unknown prerequisite recipe",
    );
  }
  for (const d of Object.values(c.weapons)) {
    const error = `Invalid weapon ${d.id}`;
    assert(
      keys(d, [
        "id",
        "kind",
        "damage",
        "damageType",
        "range",
        "stamina",
        "windup",
        "active",
        "recovery",
        "arc",
        "knockback",
        "block",
        "structure",
        "animation",
        "drawTime",
        "velocity",
      ]) && c.items[d.id]?.category === "tool",
      error,
    );
    assert(
      enumValue(d.kind, ["melee", "bow"]) &&
        enumValue(d.damageType, damageKeys) &&
        enumValue(d.animation, ["swing", "thrust", "bow"]) &&
        typeof d.block === "boolean",
      error,
    );
    for (const k of [
      "damage",
      "range",
      "stamina",
      "windup",
      "active",
      "recovery",
      "arc",
      "knockback",
      "structure",
    ] as const)
      assert(number(d[k]), `${error}: ${k}`);
    assert(
      d.range > 0 &&
        d.range <= 150 &&
        d.recovery >= 0.05 &&
        d.arc <= 360 &&
        d.structure <= 1 &&
        d.windup + d.active + d.recovery <= 60,
      error,
    );
    if (d.kind === "melee")
      assert(d.active > 0 && d.animation !== "bow", error);
    if (d.kind === "bow")
      assert(
        number(d.drawTime, 0.05, 60) &&
          Array.isArray(d.velocity) &&
          d.velocity.length === 2 &&
          d.velocity.every((v) => number(v, 1, 200)) &&
          d.velocity[0] <= d.velocity[1] &&
          d.animation === "bow",
        error,
      );
    const model = c.items[d.id].equipment?.model;
    assert(
      d.id === "hands" ||
        (model &&
          (d.kind === "bow"
            ? model === "bow"
            : ["axe", "pickaxe", "club", "spear", "sword"].includes(model))),
      `${error}: choose a compatible existing equipment model`,
    );
  }
  for (const d of Object.values(c.consumables)) {
    const error = `Invalid consumable ${d.id}`;
    assert(
      keys(d, [
        "id",
        "hunger",
        "thirst",
        "health",
        "stamina",
        "temperature",
        "status",
        "charges",
      ]) && c.items[d.id]?.category === "consumable",
      error,
    );
    for (const k of [
      "hunger",
      "thirst",
      "health",
      "stamina",
      "temperature",
    ] as const)
      if (d[k] !== undefined) assert(number(d[k], -100, 100), error);
    if (d.status)
      assert(
        keys(d.status, ["id", "duration"]) &&
          Object.hasOwn(EFFECTS, d.status.id) &&
          number(d.status.duration, 0.1, 3600),
        error,
      );
    if (d.charges !== undefined)
      assert(
        integer(d.charges, 1, 100) && c.items[d.id].maxStack === 1,
        `${error}: charged items must be nonstackable (empty returns a flask)`,
      );
  }
  const animalKeys = Object.keys(animalRegistry.all()[0]);
  for (const d of Object.values(c.animals)) {
    const error = `Invalid animal ${d.id}`;
    assert(
      keys(d, animalKeys) &&
        label(d.name) &&
        enumValue(d.temperament, ["passive", "defensive", "predator"]),
      error,
    );
    for (const [k, v] of Object.entries(d))
      if (
        !["id", "name", "temperament", "biomes", "states", "loot"].includes(k)
      )
        assert(number(v, 0, 1e7), `${error}: ${k}`);
    assert(
      d.health > 0 &&
        d.radius >= 0.1 &&
        d.radius <= 3 &&
        d.height >= 0.2 &&
        d.height <= 5 &&
        d.run <= 30 &&
        d.walk <= 30 &&
        d.attackCooldown >= 0.1 &&
        d.perceptionInterval >= 0.05 &&
        d.fov <= 360 &&
        d.maxSlope <= 1,
      error,
    );
    assert(
      Array.isArray(d.biomes) &&
        d.biomes.every((v) =>
          [
            "Grasslands",
            "Forest",
            "Desert",
            "Mountains",
            "Snowy mountains",
            "Beaches",
            "Ocean",
            "Pine Forest",
            "Autumn Forest",
            "Tundra",
            "Swamp",
          ].includes(v),
        ),
      error,
    );
    assert(
      Array.isArray(d.states) &&
        d.states.every((v) =>
          [
            "Idle",
            "Wander",
            "Graze",
            "Patrol",
            "Alert",
            "Flee",
            "Chase",
            "Attack",
            "Return",
            "Dead",
          ].includes(v),
        ),
      error,
    );
    for (const [id, quantity] of Object.entries(d.loot))
      assert(
        Object.hasOwn(c.items, id) && integer(quantity),
        `${error}: loot item ${id}`,
      );
  }
  for (const d of Object.values(c.weather)) {
    assert(
      keys(d, [
        "id",
        "cloud",
        "precipitation",
        "wind",
        "temperatureOffset",
        "humidity",
        "fog",
        "lightning",
      ]),
      `Invalid weather ${d.id}`,
    );
    for (const k of [
      "cloud",
      "precipitation",
      "humidity",
      "fog",
      "lightning",
    ] as const)
      assert(number(d[k], 0, 1), `Invalid weather ${d.id}.${k}`);
    assert(
      number(d.wind, 0, 40) && number(d.temperatureOffset, -40, 40),
      `Invalid weather ${d.id}`,
    );
  }
}
