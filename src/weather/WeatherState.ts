export const conditions = [
  "Clear",
  "Partly Cloudy",
  "Overcast",
  "Light Rain",
  "Heavy Rain",
  "Thunderstorm",
  "Light Snow",
  "Blizzard",
  "Fog",
] as const;
export type WeatherCondition = (typeof conditions)[number];
export type PrecipitationType = "none" | "rain" | "snow" | "mixed";
export type WeatherQuality = "low" | "medium" | "high" | "ultra";
export interface WeatherSample {
  condition: WeatherCondition;
  precipitationType: PrecipitationType;
  cloud: number;
  precipitation: number;
  snow: number;
  windX: number;
  windZ: number;
  windSpeed: number;
  temperatureOffset: number;
  temperature: number;
  humidity: number;
  fog: number;
  lightning: number;
  region: string;
}
export interface WeatherSettings {
  quality: WeatherQuality;
  rendering: boolean;
  reducedFlashes: boolean;
  volume: number;
  muted: boolean;
  intensity: number;
}
export interface WeatherSave {
  version: 1;
  /** New worlds start dry; persisted so reconnects never restart the introduction. */
  calmStart?: 1;
  time: number;
  settings: WeatherSettings;
}
export const defaultWeatherSettings: WeatherSettings = {
  quality: "medium",
  rendering: true,
  reducedFlashes: false,
  volume: 0.7,
  muted: false,
  intensity: 1,
};
export const weatherPresets = {
  low: { particles: 220, clouds: 12, surfaces: 0.35, puddles: 0, wind: 0.35 },
  medium: { particles: 650, clouds: 24, surfaces: 0.8, puddles: 0, wind: 0.7 },
  high: { particles: 1300, clouds: 40, surfaces: 1, puddles: 1, wind: 1 },
  ultra: { particles: 2000, clouds: 56, surfaces: 1, puddles: 1, wind: 1 },
} as const;
export interface WeatherDefinition {
  cloud: number;
  precipitation: number;
  wind: number;
  temperatureOffset: number;
  humidity: number;
  fog: number;
  lightning: number;
}
export const weatherDefinitions: Record<WeatherCondition, WeatherDefinition> = {
  Clear: {
    cloud: 0.08,
    precipitation: 0,
    wind: 2,
    temperatureOffset: 1,
    humidity: 0.35,
    fog: 0.02,
    lightning: 0,
  },
  "Partly Cloudy": {
    cloud: 0.4,
    precipitation: 0,
    wind: 4,
    temperatureOffset: 0,
    humidity: 0.5,
    fog: 0.05,
    lightning: 0,
  },
  Overcast: {
    cloud: 0.78,
    precipitation: 0,
    wind: 5,
    temperatureOffset: -2,
    humidity: 0.7,
    fog: 0.12,
    lightning: 0,
  },
  "Light Rain": {
    cloud: 0.8,
    precipitation: 0.3,
    wind: 5,
    temperatureOffset: -3,
    humidity: 0.86,
    fog: 0.16,
    lightning: 0,
  },
  "Heavy Rain": {
    cloud: 0.95,
    precipitation: 0.8,
    wind: 10,
    temperatureOffset: -5,
    humidity: 0.95,
    fog: 0.32,
    lightning: 0,
  },
  Thunderstorm: {
    cloud: 1,
    precipitation: 1,
    wind: 17,
    temperatureOffset: -6,
    humidity: 1,
    fog: 0.43,
    lightning: 0.7,
  },
  "Light Snow": {
    cloud: 0.8,
    precipitation: 0.35,
    wind: 4,
    temperatureOffset: -4,
    humidity: 0.85,
    fog: 0.26,
    lightning: 0,
  },
  Blizzard: {
    cloud: 1,
    precipitation: 1,
    wind: 19,
    temperatureOffset: -9,
    humidity: 0.95,
    fog: 0.75,
    lightning: 0,
  },
  Fog: {
    cloud: 0.5,
    precipitation: 0,
    wind: 1,
    temperatureOffset: -1,
    humidity: 0.98,
    fog: 0.85,
    lightning: 0,
  },
};
export interface WeatherOverride {
  condition: WeatherCondition | "Automatic";
  precipitation: number;
  wind: number;
  direction: number;
  cloud: number;
  snow: number;
  speed: number;
}
export const emptyWeatherOverride = (): WeatherOverride => ({
  condition: "Automatic",
  precipitation: -1,
  wind: -1,
  direction: -1,
  cloud: -1,
  snow: -1,
  speed: 1,
});
export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
export function conditionFor(
  s: Pick<
    WeatherSample,
    "precipitation" | "snow" | "windSpeed" | "lightning" | "fog" | "cloud"
  >,
): WeatherCondition {
  if (s.precipitation > 0.08)
    return s.snow > 0.5
      ? s.windSpeed > 12 && s.precipitation > 0.65
        ? "Blizzard"
        : "Light Snow"
      : s.lightning > 0.12
        ? "Thunderstorm"
        : s.precipitation > 0.62
          ? "Heavy Rain"
          : "Light Rain";
  return s.fog > 0.55
    ? "Fog"
    : s.cloud > 0.68
      ? "Overcast"
      : s.cloud > 0.22
        ? "Partly Cloudy"
        : "Clear";
}

export function precipitationType(
  s: Pick<WeatherSample, "precipitation" | "snow">,
): PrecipitationType {
  return s.precipitation < 0.01
    ? "none"
    : s.snow > 0.95
      ? "snow"
      : s.snow < 0.05
        ? "rain"
        : "mixed";
}
