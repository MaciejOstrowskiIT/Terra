import type { VehicleDefinition } from "../vehicles/VehicleRegistry";
import type {
  StationDefinition,
  FuelDefinition,
  TechnologyDefinition,
  UpgradeDefinition,
  RepairDefinition,
} from "../crafting/StationRegistry";
import type { BuildingDefinition } from "../building/BuildingRegistry";
import type {
  FishDefinition,
  RodDefinition,
  BaitDefinition,
} from "../fishing/FishingRegistry";
import type {
  RiverSettings,
  WaterBiome,
  WaterPreset,
} from "../water/WaterDefinitions";
import type { ItemDefinition } from "../items/ItemRegistry";
import type { CraftingRecipe } from "../crafting/RecipeRegistry";
import type { WeaponDefinition } from "../combat/WeaponRegistry";
import type { AnimalDefinition } from "../wildlife/AnimalRegistry";
import type { ConsumableEffect } from "../survival/ConsumableEffects";
import type {
  WeatherCondition,
  WeatherDefinition,
} from "../weather/WeatherState";
import type { Environment } from "../survival/SurvivalService";
import type { DamageEvent } from "../combat/CombatTypes";
import type { ModPerformanceAPI } from "../profiling/ModPerformanceAPI";
import type {
  SkillDefinition,
  PerkDefinition,
  ProgressionModifier,
} from "../progression/ProgressionRegistry";

export const MOD_API_VERSION = 1;
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
type DeepPatch<T> = {
  [P in keyof T]?: T[P] extends readonly unknown[]
    ? T[P]
    : NonNullable<T[P]> extends object
      ? DeepPatch<NonNullable<T[P]>>
      : T[P];
};
export type DefinitionPatch<T> = DeepPatch<Omit<T, "id">>;
export interface ModDefinitions {
  vehicles: VehicleDefinition;
  skills: SkillDefinition;
  perks: PerkDefinition;
  progressionModifiers: ProgressionModifier;
  fish: FishDefinition;
  rods: RodDefinition;
  baits: BaitDefinition;
  rivers: RiverSettings;
  waterBiomes: WaterBiome;
  waterMaterials: WaterPreset;
  buildings: BuildingDefinition;
  stations: StationDefinition;
  fuels: FuelDefinition;
  technologies: TechnologyDefinition;
  upgrades: UpgradeDefinition;
  repairs: RepairDefinition;
  items: ItemDefinition;
  recipes: CraftingRecipe;
  weapons: WeaponDefinition;
  consumables: ConsumableEffect & { id: string };
  animals: AnimalDefinition;
  weather: WeatherDefinition & { id: WeatherCondition };
}
export type DefinitionKind = keyof ModDefinitions;
export type ModCatalog = {
  [K in DefinitionKind]: Record<string, ModDefinitions[K]>;
};
export type ContentChanges<T> = {
  add?: T[];
  patch?: Record<string, DefinitionPatch<T>>;
};
export type ModContent = {
  [K in DefinitionKind]?: K extends "animals" | "weather"
    ? Omit<ContentChanges<ModDefinitions[K]>, "add">
    : ContentChanges<ModDefinitions[K]>;
};

export interface ModManifest {
  apiVersion: 1;
  id: string;
  version: string;
  name: string;
  description?: string;
  /** Exact versions; dependency order is computed by the loader. */
  dependencies?: Record<string, string>;
  content?: ModContent;
}
export interface ModRegistryAPI<T> {
  get(id: string): Readonly<T> | undefined;
  all(): Readonly<T>[];
  patch(id: string, patch: DefinitionPatch<T>): void;
  register(definition: T): void;
}
export interface ModAPI {
  readonly vehicles: ModRegistryAPI<VehicleDefinition>;
  readonly skills: ModRegistryAPI<SkillDefinition>;
  readonly perks: ModRegistryAPI<PerkDefinition>;
  readonly progressionModifiers: ModRegistryAPI<ProgressionModifier>;
  readonly fish: ModRegistryAPI<FishDefinition>;
  readonly rods: ModRegistryAPI<RodDefinition>;
  readonly baits: ModRegistryAPI<BaitDefinition>;
  readonly rivers: ModRegistryAPI<RiverSettings>;
  readonly waterBiomes: ModRegistryAPI<WaterBiome>;
  readonly waterMaterials: ModRegistryAPI<WaterPreset>;
  readonly buildings: ModRegistryAPI<BuildingDefinition>;
  readonly performance: ModPerformanceAPI;
  readonly version: 1;
  readonly id: string;
  readonly stations: ModRegistryAPI<StationDefinition>;
  readonly fuels: ModRegistryAPI<FuelDefinition>;
  readonly technologies: ModRegistryAPI<TechnologyDefinition>;
  readonly upgrades: ModRegistryAPI<UpgradeDefinition>;
  readonly repairs: ModRegistryAPI<RepairDefinition>;
  readonly items: ModRegistryAPI<ItemDefinition>;
  readonly recipes: ModRegistryAPI<CraftingRecipe>;
  readonly weapons: ModRegistryAPI<WeaponDefinition>;
  readonly consumables: ModRegistryAPI<ConsumableEffect & { id: string }>;
  readonly animals: Omit<ModRegistryAPI<AnimalDefinition>, "register">;
  readonly weather: Omit<
    ModRegistryAPI<WeatherDefinition & { id: WeatherCondition }>,
    "register"
  >;
  readonly hooks: {
    environment(
      handler: (environment: Readonly<Environment>) => Environment,
    ): void;
    damage(
      handler: (amount: number, event: Readonly<DamageEvent>) => number,
    ): void;
    worldLoaded(handler: (world: Readonly<{ seed: string }>) => void): void;
  };
  /** World-scoped JSON state, available in hooks after the world has loaded. */
  readonly state: { get(): JsonValue; set(value: JsonValue): void };
}
export interface TerraMod extends ModManifest {
  setup?: (api: ModAPI) => void;
}
export interface ModLock {
  id: string;
  version: string;
  fingerprint: string;
}
export interface ModSave {
  version: 1;
  profile: ModLock[];
  state: Record<string, JsonValue>;
}
export interface LoadedMod {
  manifest: ModManifest;
  fingerprint: string;
  setup?: TerraMod["setup"];
  source: string;
}
export interface ModIndex {
  version: 1;
  enabled: string[];
  plugins?: string[];
}
