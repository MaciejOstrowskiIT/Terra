import { defaultConfig, type WorldConfig } from "./types";
import { riverSettings } from "../water/WaterDefinitions";
export const generationKeys = [
  "chunkSize",
  "resolution",
  "heightScale",
  "seaLevel",
  "frequency",
  "amplitude",
  "lacunarity",
  "persistence",
  "vegetationDensity",
] as const;
export type GenerationParameters = Pick<
  WorldConfig,
  (typeof generationKeys)[number]
>;
export interface WorldGenerationMetadata {
  version: 1 | 2;
  parameters: GenerationParameters;
  waterVersion?: 2 | 3 | 4 | 5;
  riverSettings?: import("../water/WaterDefinitions").RiverSettings;
}
export function generationMetadata(
  config: WorldConfig = defaultConfig,
  version: 1 | 2 = config.generatorVersion ?? 2,
): WorldGenerationMetadata {
  const parameters = {} as GenerationParameters;
  for (const key of generationKeys) parameters[key] = config[key];
  return {
    version,
    parameters,
    waterVersion: config.waterVersion ?? 5,
    ...((config.waterVersion ?? 5) >= 3
      ? {
          riverSettings: structuredClone(
            config.riverSettings ?? riverSettings.all().at(-1)!,
          ),
        }
      : {}),
  };
}
export function readGenerationMetadata(raw: unknown): WorldGenerationMetadata {
  const value = raw as WorldGenerationMetadata;
  if (!value || ![1, 2].includes(value.version) || !value.parameters)
    throw new Error(
      "World generator metadata is missing or unsupported. The saved world has not been changed.",
    );
  const limits: Record<(typeof generationKeys)[number], [number, number]> = {
    chunkSize: [64, 256],
    resolution: [16, 128],
    heightScale: [50, 500],
    seaLevel: [-100, 150],
    frequency: [0.0001, 0.01],
    amplitude: [0.1, 3],
    lacunarity: [1, 4],
    persistence: [0.1, 0.9],
    vegetationDensity: [0, 3],
  };
  for (const key of generationKeys) {
    const n = value.parameters[key],
      [min, max] = limits[key];
    if (!Number.isFinite(n) || n < min || n > max)
      throw new Error(
        "Invalid saved terrain parameters. Refusing to regenerate this world.",
      );
  }
  if (
    ![64, 128, 256].includes(value.parameters.chunkSize) ||
    !Number.isInteger(value.parameters.resolution)
  )
    throw new Error("Unsupported saved terrain grid.");
  if (
    value.waterVersion !== undefined &&
    ![2, 3, 4, 5].includes(value.waterVersion)
  )
    throw new Error("Unsupported hydrology version. Saved world unchanged.");
  const settings = value.riverSettings;
  if (
    settings &&
    (![
      settings.minWidth,
      settings.maxWidth,
      settings.depthScale,
      settings.bankWidth,
      settings.meander,
      settings.flowScale,
    ].every((n) => Number.isFinite(n) && n >= 0) ||
      settings.minWidth < 1.5 ||
      settings.maxWidth > 40 ||
      settings.minWidth > settings.maxWidth ||
      settings.depthScale < 0.2 ||
      settings.depthScale > 3 ||
      settings.bankWidth > 24 ||
      settings.meander > 2 ||
      settings.flowScale > 3)
  )
    throw new Error("Invalid saved river settings.");
  return generationMetadata(
    {
      ...defaultConfig,
      ...value.parameters,
      waterVersion: value.waterVersion ?? 2,
      riverSettings: settings,
    },
    value.version,
  );
}
export function applyGenerationMetadata(
  config: WorldConfig,
  metadata: WorldGenerationMetadata,
): void {
  Object.assign(config, metadata.parameters, {
    generatorVersion: metadata.version,
    waterVersion: metadata.waterVersion ?? 2,
    riverSettings: metadata.riverSettings,
  });
}
