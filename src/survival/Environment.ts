import { weatherExposure } from "../weather/WeatherExposure";
import { waterBiome } from "../water/WaterDefinitions";
import { buildingCoversPoint } from "../building/BuildingCover";
import type { WeatherSample } from "../weather/WeatherState";
import type { BuildingService } from "../building/BuildingService";
import type { Vec3 } from "../building/BuildingRegistry";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import type { SurvivalService, Environment } from "./SurvivalService";
const base: Record<string, number> = {
  Grasslands: 20,
  Forest: 17,
  Desert: 24,
  Mountains: 8,
  "Snowy mountains": -9,
  Beaches: 23,
  Ocean: 17,
};
/** Eight short wall probes plus a supported overhead roof. Cached until motion or construction changes. */
export class EnvironmentSampler {
  water?: import("../water/WaterVolumeSystem").WaterVolumeSystem;
  private revision = -1;
  private anchor: Vec3 = [Infinity, Infinity, Infinity];
  private cover = false;
  private roofed = false;
  constructor(private buildings: BuildingService) {}
  sample(
    position: Vec3,
    terrain: TerrainGenerator,
    survival: SurvivalService,
    moving: boolean,
    sprinting: boolean,
    weather?: WeatherSample,
  ): Environment {
    const [x, y, z] = position,
      near = this.buildings.nearby(x, z, 10);
    if (
      this.revision !== this.buildings.revision ||
      Math.hypot(x - this.anchor[0], y - this.anchor[1], z - this.anchor[2]) >
        0.4
    ) {
      this.revision = this.buildings.revision;
      this.anchor = [...position];
      const roof = near.some(
        (p) =>
          this.buildings.isSupported(p.id) &&
          p.position[1] >= y + 1.8 &&
          p.position[1] <= y + 7 &&
          buildingCoversPoint(p, x, z),
      );
      let blocked = 0;
      if (roof)
        for (let i = 0; i < 8; i++) {
          const dx = Math.cos((i * Math.PI) / 4),
            dz = Math.sin((i * Math.PI) / 4);
          if (
            near.some((p) => {
              if (
                !["wall", "doorway", "door"].includes(p.type) ||
                !this.buildings.isSupported(p.id) ||
                (p.type === "door" && p.doorOpen) ||
                y + 1.2 < p.position[1] ||
                y + 1.2 > p.position[1] + 2.7
              )
                return false;
              const c = Math.cos(p.yaw),
                s = Math.sin(p.yaw),
                ox = (x - p.position[0]) * c - (z - p.position[2]) * s,
                oz = (x - p.position[0]) * s + (z - p.position[2]) * c,
                rx = dx * c - dz * s,
                rz = dx * s + dz * c;
              if (Math.abs(rz) < 0.0001) return false;
              const t = -oz / rz,
                lx = ox + rx * t;
              return (
                t > 0.05 &&
                t < 7.5 &&
                Math.abs(lx) <= (p.type === "door" ? 0.8 : 1.5) + 0.05 &&
                !(p.type === "doorway" && Math.abs(lx) < 0.8)
              );
            })
          )
            blocked++;
        }
      this.roofed = roof;
      this.cover = roof && blocked === 8;
    }
    let heat = 0;
    for (const p of near)
      if (p.type === "torch" || (p.type === "campfire" && p.lit)) {
        const d = Math.hypot(
          p.position[0] - x,
          p.position[1] - y,
          p.position[2] - z,
        );
        if (d < (p.type === "torch" ? 2.5 : 6))
          heat = Math.min(
            22,
            heat +
              (p.type === "torch" ? 2 : 20) *
                (1 - d / (p.type === "torch" ? 2.5 : 6)),
          );
      }
    const surface = terrain.surface(x, z),
      biome = terrain.biomes.sample(x, z, surface.height, surface.slope).name;
    const climate = terrain.biomes.sample(x, z, surface.height, surface.slope);
    const daytime =
      Math.cos(((survival.hour - 14) / 24) * Math.PI * 2) *
      (biome === "Desert" ? 15 : 5);
    const waterSample = this.water?.query(x, y + 0.2, z),
      waterTemperature =
        waterBiome(waterSample?.waterType ?? "river")?.temperature ?? 14;
    const inWater = waterSample
        ? waterSample.isInside
        : y < terrain.waterLevel(x, z) + 0.25,
      effects = weather
        ? weatherExposure(weather, this.roofed, this.cover, inWater)
        : { wetting: 0, chill: 0, response: 1 };
    return {
      position,
      headSubmerged: this.water?.query(x, y + 1.62, z).isInside ?? false,
      roofed: this.roofed,
      weatherWetting: effects.wetting,
      windChill: effects.chill,
      temperatureResponse:
        effects.response *
        (inWater ? Math.max(1.3, 2 - waterTemperature * 0.02) : 1),
      temperature:
        (terrain.version === 2
          ? (climate.temperature ?? 0.5) * 48 - 8
          : (base[biome] ?? 20) -
            Math.max(0, y - terrain.config.seaLevel) * 0.025) +
        daytime +
        (weather?.temperatureOffset ?? 0),
      heat,
      sheltered: this.cover,
      inWater,
      moving,
      sprinting,
    };
  }
}
