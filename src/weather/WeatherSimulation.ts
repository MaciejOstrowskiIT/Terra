import { isBlankSeed } from "../world/SandboxSeed";
import { WeatherRegions, type WeatherClimate } from "./WeatherRegion";
import {
  defaultWeatherSettings,
  weatherDefinitions,
  conditionFor,
  precipitationType,
  clamp01,
  type WeatherSample,
  type WeatherCondition,
  type WeatherSettings,
  type WeatherSave,
} from "./WeatherState";
import { gustAt } from "./WindSystem";
const smooth = (t: number) => t * t * (3 - 2 * t),
  mix = (a: number, b: number, t: number) => a + (b - a) * t;
export class WeatherSimulation {
  revision = 0;
  time = 0;
  private calmStart = false;
  private blank = false;
  readonly settings = { ...defaultWeatherSettings };
  regions = new WeatherRegions("", () => ({ temperature: 16, moisture: 0.5 }));
  key = "";
  bindClimate(callback: (x: number, z: number) => WeatherClimate): void {
    this.regions = new WeatherRegions(this.key, callback);
  }
  restore(
    raw: unknown,
    seed: string,
    generator: 1 | 2,
    fallbackTime = 0,
  ): void {
    this.revision++;
    const state = raw as Partial<WeatherSave> | null;
    this.key = `${seed}:g${generator}:weather1`;
    this.blank = isBlankSeed(seed);
    this.calmStart =
      state?.version === 1
        ? state.calmStart === 1
        : raw == null && fallbackTime === 0;
    this.time =
      state?.version === 1 && Number.isFinite(state.time)
        ? Math.max(0, Math.min(1e12, state.time!))
        : fallbackTime;
    Object.assign(this.settings, defaultWeatherSettings);
    const p = state?.settings;
    if (p) {
      if (["low", "medium", "high", "ultra"].includes(p.quality))
        this.settings.quality = p.quality;
      for (const k of ["rendering", "reducedFlashes", "muted"] as const)
        if (typeof p[k] === "boolean") this.settings[k] = p[k];
      if (Number.isFinite(p.volume)) this.settings.volume = clamp01(p.volume);
      if (Number.isFinite(p.intensity))
        this.settings.intensity = Math.max(0.25, Math.min(2, p.intensity));
    }
    this.bindClimate(() => ({ temperature: 16, moisture: 0.5 }));
  }
  advance(dt: number): void {
    if (Number.isFinite(dt) && dt > 0)
      this.time = Math.min(1e12, this.time + dt);
  }
  snapshot(): WeatherSave {
    return {
      version: 1,
      time: this.time,
      settings: { ...this.settings },
      ...(this.calmStart ? { calmStart: 1 as const } : {}),
    };
  }
  private frame(x: number, z: number, epoch: number): WeatherSample {
    const c = this.regions.get(x, z),
      r = (salt: string) => this.regions.random(x, z, epoch, salt),
      chance = clamp01(r("front") + (c.moisture - 0.5) * 0.3);
    let name: WeatherCondition =
      chance < 0.22
        ? "Clear"
        : chance < 0.43
          ? "Partly Cloudy"
          : chance < 0.61
            ? "Overcast"
            : chance < 0.69 && c.moisture > 0.5
              ? "Fog"
              : chance < 0.84
                ? "Light Rain"
                : chance < 0.95
                  ? "Heavy Rain"
                  : "Thunderstorm";
    if (c.temperature < 4 && weatherDefinitions[name].precipitation > 0)
      name = name === "Light Rain" ? "Light Snow" : "Blizzard";
    const d = weatherDefinitions[name],
      angle = r("direction") * Math.PI * 2,
      wind = d.wind * (0.8 + r("strength") * 0.4);
    return {
      condition: name,
      precipitationType: "none",
      cloud: d.cloud,
      precipitation: d.precipitation,
      windX: Math.cos(angle) * wind,
      windZ: Math.sin(angle) * wind,
      windSpeed: wind,
      temperatureOffset: d.temperatureOffset,
      temperature: c.temperature,
      humidity: d.humidity,
      fog: d.fog,
      lightning: d.lightning,
      snow: 0,
      region: c.id,
    };
  }
  sample(x: number, z: number, time = this.time): WeatherSample {
    if (this.blank)
      return {
        condition: "Clear",
        precipitationType: "none",
        cloud: 0.08,
        precipitation: 0,
        windX: 0,
        windZ: 0,
        windSpeed: 0,
        temperatureOffset: 0,
        temperature: 20,
        humidity: 0.35,
        fog: 0.02,
        lightning: 0,
        snow: 0,
        region: "blank",
      };
    const clock = Math.round(Math.max(0, time) * 10) / 10,
      period = 720,
      epoch = Math.floor(clock / period),
      phase = smooth(clock / period - epoch),
      size = this.regions.size;
    // Advected fronts, bilinear neighbor influence, and eased temporal keyframes.
    const gx = (x - clock * 0.75) / size,
      gz = (z - clock * 0.35) / size,
      ix = Math.floor(gx),
      iz = Math.floor(gz),
      u = smooth(gx - ix),
      v = smooth(gz - iz);
    const out = {} as WeatherSample,
      keys = [
        "cloud",
        "precipitation",
        "windX",
        "windZ",
        "temperatureOffset",
        "temperature",
        "humidity",
        "fog",
        "lightning",
      ] as const;
    for (const k of keys) out[k] = 0;
    for (let dz = 0; dz < 2; dz++)
      for (let dx = 0; dx < 2; dx++) {
        const a = this.frame(ix + dx, iz + dz, epoch),
          b = this.frame(ix + dx, iz + dz, epoch + 1),
          weight = (dx ? u : 1 - u) * (dz ? v : 1 - v);
        for (const k of keys) out[k] += mix(a[k], b[k], phase) * weight;
      }
    // A new world's first three simulated minutes are dry. Ease back into the
    // seeded regional fronts over five minutes; loading/reconnecting never resets it.
    if (this.calmStart && clock < 480) {
      const front = smooth(clamp01((clock - 180) / 300));
      const clear = weatherDefinitions.Clear;
      out.cloud = mix(Math.min(out.cloud, 0.4), out.cloud, front);
      out.precipitation *= front;
      out.lightning *= front;
      out.fog = mix(Math.min(out.fog, 0.05), out.fog, front);
      out.humidity = mix(clear.humidity, out.humidity, front);
      out.temperatureOffset = mix(
        clear.temperatureOffset,
        out.temperatureOffset,
        front,
      );
      out.windX *= mix(0.4, 1, front);
      out.windZ *= mix(0.4, 1, front);
    }
    const local = this.regions.climateAt(x, z);
    out.temperature =
      local.temperature +
      out.temperatureOffset +
      Math.cos(((((9 + clock / 100) % 24) - 14) / 24) * Math.PI * 2) * 5;
    out.precipitation = clamp01(out.precipitation * this.settings.intensity);
    out.snow = clamp01((2 - out.temperature) / 4);
    const gust = gustAt(clock, x, z);
    out.windX *= gust;
    out.windZ *= gust;
    out.windSpeed = Math.hypot(out.windX, out.windZ);
    out.fog = clamp01(out.fog + out.precipitation * out.snow * 0.25);
    if (out.snow > 0.5) out.lightning = 0;
    out.region = `${Math.floor(x / size)},${Math.floor(z / size)}`;
    out.condition = conditionFor(out);
    out.precipitationType = precipitationType(out);
    return out;
  }
  event(
    x: number,
    z: number,
    slot: number,
  ): { id: string; time: number; x: number; z: number } | null {
    const size = this.regions.size,
      r = (salt: string) => this.regions.random(x, z, slot, salt),
      time = slot * 30 + 2 + r("time") * 25,
      wx = (x + r("x") - 0.5) * size,
      wz = (z + r("z") - 0.5) * size,
      s = this.sample(wx, wz, time);
    return r("strike") < s.lightning * 0.22
      ? { id: `${this.key}:${x},${z}:${slot}`, time, x: wx, z: wz }
      : null;
  }
}
