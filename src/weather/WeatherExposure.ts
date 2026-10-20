import type { BuildingService } from "../building/BuildingService";
import type { PlacedBuilding } from "../building/BuildingTypes";
import type { WeatherSample } from "./WeatherState";
import { windChill } from "./WindSystem";
import { isWeatherCover, buildingCoversPoint } from "../building/BuildingCover";
export function weatherExposure(
  weather: WeatherSample,
  roofed: boolean,
  enclosed: boolean,
  inWater = false,
): { wetting: number; chill: number; response: number } {
  const exposure = roofed ? 0.025 : 1,
    windExposure = enclosed ? 0.1 : roofed ? 0.5 : 1;
  return {
    wetting: inWater
      ? 0
      : weather.precipitation * (1 - weather.snow * 0.65) * 12 * exposure,
    chill:
      windChill(weather.temperature, weather.windSpeed, windExposure) +
      weather.precipitation * weather.snow * 3 * exposure,
    response: 1 + weather.snow * weather.precipitation * 0.6 * windExposure,
  };
}
export function roofHeight(
  buildings: BuildingService,
  x: number,
  z: number,
): number {
  return roofHeightForPieces(
    buildings
      .nearby(x, z, 9)
      .filter((p) => isWeatherCover(p) && buildings.isSupported(p.id)),
    x,
    z,
  );
}
/** Cached supported pieces: cheap exact footprint tests, without a spatial query per drop. */
export function roofHeightForPieces(
  pieces: readonly PlacedBuilding[],
  x: number,
  z: number,
): number {
  let height = -10000;
  for (const p of pieces)
    if (buildingCoversPoint(p, x, z))
      height = Math.max(
        height,
        p.position[1] + (p.type === "roof" ? 0.8 : 0.1),
      );
  return height;
}
/** Rasterize nearby roofs once when moving/building, rather than querying every texture pixel. */
export function rasterizeRoofCover(
  buildings: BuildingService,
  pixels: Float32Array,
  ox: number,
  oz: number,
  resolution: number,
  span: number,
): void {
  pixels.fill(-10000);
  const cell = span / resolution;
  for (const p of buildings.nearby(ox + span / 2, oz + span / 2, span)) {
    if (!isWeatherCover(p) || !buildings.isSupported(p.id)) continue;
    const minX = Math.max(0, Math.floor((p.position[0] - 2.2 - ox) / cell)),
      maxX = Math.min(
        resolution - 1,
        Math.floor((p.position[0] + 2.2 - ox) / cell),
      ),
      minZ = Math.max(0, Math.floor((p.position[2] - 2.2 - oz) / cell)),
      maxZ = Math.min(
        resolution - 1,
        Math.floor((p.position[2] + 2.2 - oz) / cell),
      ),
      c = Math.cos(p.yaw),
      s = Math.sin(p.yaw);
    for (let z = minZ; z <= maxZ; z++)
      for (let x = minX; x <= maxX; x++)
        if (
          buildingCoversPoint(p, ox + (x + 0.5) * cell, oz + (z + 0.5) * cell)
        ) {
          const i = (z * resolution + x) * 4;
          pixels[i] = Math.max(
            pixels[i],
            p.position[1] + (p.type === "roof" ? 0.8 : 0.1),
          );
        }
  }
}
export function wildlifeWeatherPolicy(
  species: string,
  s: WeatherSample,
): { activity: number; seekCover: boolean } {
  const severe =
    s.condition === "Blizzard" || s.precipitation > 0.7 || s.windSpeed > 13;
  return {
    activity:
      species === "wolf" && !severe
        ? 1
        : severe
          ? 0.35
          : species === "rabbit" && s.precipitation > 0.2
            ? 0.55
            : 1,
    seekCover: severe || (species === "rabbit" && s.precipitation > 0.2),
  };
}
