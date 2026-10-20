/** Stable public entry point for bundled TypeScript plugins. */
export type {
  TerraMod,
  ModAPI,
  ModManifest,
  ModContent,
  DefinitionPatch,
  JsonValue,
} from "./ModTypes";
export { MOD_API_VERSION } from "./ModTypes";
export type { ModPerformanceAPI } from "../profiling/ModPerformanceAPI";

export type {
  StationDefinition,
  FuelDefinition,
  TechnologyDefinition,
  UpgradeDefinition,
  RepairDefinition,
} from "../crafting/StationRegistry";
export type { CraftingRecipe } from "../crafting/RecipeRegistry";
export type {
  BuildingDefinition,
  BuildingHinge,
  ClimbDefinition,
  FloorOpening,
  SnapPoint,
  Connector,
} from "../building/BuildingRegistry";

export type {
  FishDefinition,
  RodDefinition,
  BaitDefinition,
} from "../fishing/FishingRegistry";
export type {
  RiverSettings,
  WaterBiome,
  WaterPreset,
} from "../water/WaterDefinitions";
