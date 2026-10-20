import { DefinitionRegistry } from "../mods/DefinitionRegistry";
export interface RiverSettings {
  id: string;
  minWidth: number;
  maxWidth: number;
  depthScale: number;
  bankWidth: number;
  meander: number;
  flowScale: number;
}
export interface WaterPreset {
  id: string;
  shallow: string;
  deep: string;
  foam: string;
  opacity: number;
  roughness: number;
}
export interface WaterBiome {
  id: string;
  waterType: "river" | "lake" | "ocean" | "cave";
  temperature: number;
  clarity: number;
}
export const riverSettings = new DefinitionRegistry<RiverSettings>();
riverSettings.register({
  id: "terra:rivers",
  minWidth: 3,
  maxWidth: 30,
  depthScale: 1,
  bankWidth: 12,
  meander: 1,
  flowScale: 1,
});
export const waterPresets = new DefinitionRegistry<WaterPreset>();
waterPresets.register({
  id: "terra:water",
  shallow: "#6ea699",
  deep: "#184d60",
  foam: "#d3e5d4",
  opacity: 0.84,
  roughness: 0.22,
});
export const waterBiomes = new DefinitionRegistry<WaterBiome>();
for (const waterType of ["river", "lake", "ocean", "cave"] as const)
  waterBiomes.register({
    id: "terra:" + waterType,
    waterType,
    temperature: waterType === "cave" ? 8 : 14,
    clarity: waterType === "ocean" ? 18 : 10,
  });
let biomeSelection = new Map<WaterBiome["waterType"], string>();
let materialSelection = "terra:water";
/** Last registered profile of a given kind wins in the existing deterministic mod order. */
export function configureWaterDefinitions(): void {
  biomeSelection = new Map(waterBiomes.all().map((d) => [d.waterType, d.id]));
  materialSelection = waterPresets.all().at(-1)?.id ?? "terra:water";
}
export function waterBiome(
  type: WaterBiome["waterType"],
): WaterBiome | undefined {
  return waterBiomes.get(biomeSelection.get(type) ?? "terra:" + type);
}
export function waterPreset(): WaterPreset {
  return waterPresets.get(materialSelection)!;
}
configureWaterDefinitions();
