import {
  weatherDefinitions,
  conditionFor,
  precipitationType,
  type WeatherOverride,
  type WeatherSample,
} from "./WeatherState";
import type { WeatherSimulation } from "./WeatherSimulation";
/** Developer previews never mutate the authoritative simulation, time or persisted settings. */
export function previewWeather(
  sim: WeatherSimulation,
  o: WeatherOverride,
  x: number,
  z: number,
  time = sim.time,
): WeatherSample {
  const s = sim.sample(x, z, time);
  if (o.condition !== "Automatic") {
    const baseTemperature = s.temperature - s.temperatureOffset,
      d = weatherDefinitions[o.condition],
      angle = Math.atan2(s.windZ, s.windX);
    Object.assign(s, d, {
      windSpeed: d.wind,
      windX: Math.cos(angle) * d.wind,
      windZ: Math.sin(angle) * d.wind,
      snow: o.condition === "Light Snow" || o.condition === "Blizzard" ? 1 : 0,
      condition: o.condition,
    });
    s.temperature = baseTemperature + d.temperatureOffset;
    if (s.snow) {
      s.temperature = Math.min(-2, s.temperature);
      s.temperatureOffset = s.temperature - baseTemperature;
    }
  }
  if (o.precipitation >= 0) s.precipitation = o.precipitation;
  if (o.cloud >= 0) s.cloud = o.cloud;
  if (o.wind >= 0) {
    const angle = Math.atan2(s.windZ, s.windX);
    s.windSpeed = o.wind;
    s.windX = Math.cos(angle) * o.wind;
    s.windZ = Math.sin(angle) * o.wind;
  }
  if (o.direction >= 0) {
    const angle = (o.direction * Math.PI) / 180;
    s.windX = Math.cos(angle) * s.windSpeed;
    s.windZ = Math.sin(angle) * s.windSpeed;
  }
  s.condition = conditionFor(s);
  s.precipitationType = precipitationType(s);
  return s;
}
