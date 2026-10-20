import { previewWeather } from "./WeatherPreview";
import type * as THREE from "three/webgpu";
import type GUI from "lil-gui";
import type { World } from "../world/World";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { AnimalWorld } from "../wildlife/AnimalWorld";
import { ContinentalGenerator } from "../world/ContinentalGenerator";
import { WeatherRenderer } from "./WeatherRenderer";
import {
  conditions,
  emptyWeatherOverride,
  conditionFor,
  precipitationType,
  type WeatherSample,
} from "./WeatherState";
export class WeatherManager {
  readonly renderer: WeatherRenderer;
  readonly override = emptyWeatherOverride();
  current: WeatherSample;
  private key = "";
  private boundRevision = -1;
  private previewOffset = 0;
  private hud = document.createElement("div");
  private elapsed = 1;
  cells = false;
  private baseExposure: number;
  region = "";
  constructor(
    private store: WorldMutationStore,
    private world: World,
    private camera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    private animals: AnimalWorld,
    private webgpu: THREE.WebGPURenderer,
  ) {
    this.current = store.weather.sample(0, 0);
    this.renderer = new WeatherRenderer(
      world,
      camera,
      physics,
      store.buildings,
      animals.audio,
    );
    this.baseExposure = webgpu.toneMappingExposure;
    this.hud.id = "weather-status";
    this.hud.setAttribute("aria-label", "Weather");
    document.querySelector(".needs-clock")!.after(this.hud);
    this.reset();
    animals.weatherAt = (x, z) => this.sample(x, z);
  }
  private reset(): void {
    this.key = this.store.weather.key;
    this.boundRevision = this.store.weather.revision;
    this.previewOffset = 0;
    Object.assign(this.override, emptyWeatherOverride());
    const t = this.world.generator;
    this.store.weather.bindClimate((x, z) => {
      if (t.implementation instanceof ContinentalGenerator) {
        const h = t.implementation.base.height(x, z),
          c = t.implementation.base.climate(x, z, h);
        return { temperature: c.temperature * 48 - 8, moisture: c.moisture };
      }
      const s = t.surface(x, z),
        b = t.biomes.sample(x, z, s.height, s.slope);
      return {
        temperature:
          22 -
          b.forest * 5 -
          Math.max(0, s.height - t.config.seaLevel) * 0.05 -
          b.snow * 15,
        moisture: b.forest * 0.4 + 0.35,
      };
    });
    this.current = this.store.weather.sample(
      this.camera.position.x,
      this.camera.position.z,
    );
    this.renderer.reset(this.store.weather);
  }
  get previewTime(): number {
    return this.store.weather.time + this.previewOffset;
  }
  sample(x: number, z: number): WeatherSample {
    return previewWeather(
      this.store.weather,
      this.override,
      x,
      z,
      this.previewTime,
    );
  }
  update(dt: number, active: boolean, indoor: boolean, hour: number): void {
    if (
      this.key !== this.store.weather.key ||
      this.boundRevision !== this.store.weather.revision
    )
      this.reset();
    if (active) {
      this.store.weather.advance(dt);
      this.previewOffset += dt * (this.override.speed - 1);
    }
    const target = this.sample(this.camera.position.x, this.camera.position.z),
      blend = 1 - Math.exp(-Math.min(dt, 0.1) / 5);
    for (const key of [
      "cloud",
      "precipitation",
      "snow",
      "windX",
      "windZ",
      "windSpeed",
      "temperatureOffset",
      "temperature",
      "humidity",
      "fog",
      "lightning",
    ] as const)
      this.current[key] += (target[key] - this.current[key]) * blend;
    this.current.condition = conditionFor(this.current);
    this.current.precipitationType = precipitationType(this.current);
    this.current.region = target.region;
    this.renderer.update(
      dt,
      this.current,
      this.store.weather,
      this.previewTime,
      this.override,
      active,
      indoor,
      hour,
    );
    this.webgpu.toneMappingExposure =
      this.baseExposure * (1 + this.renderer.lightning.flash * 0.07);
    this.elapsed += dt;
    if (this.elapsed > 0.5) {
      this.elapsed = 0;
      const s = this.current;
      this.hud.textContent =
        this.world.underground > 0
          ? `◈ Cave shelter · ${this.world.caveTemperature.toFixed(0)} °C · still air`
          : `${s.snow > 0.5 ? "❄" : s.precipitation > 0.1 ? "☂" : s.cloud > 0.5 ? "☁" : "☀"} ${s.condition} · ${s.temperature.toFixed(0)} °C · ${s.windSpeed.toFixed(0)} m/s`;
      this.region = s.region;
      if (this.cells) this.drawCells();
      else document.getElementById("weather-cell-debug")?.remove();
    }
  }
  private drawCells(): void {
    let node = document.getElementById("weather-cell-debug");
    if (!node) {
      node = document.createElement("div");
      node.id = "weather-cell-debug";
      node.innerHTML =
        '<span></span><canvas width="180" height="180" aria-label="Nearby weather cells"></canvas>';
      document.body.append(node);
    }
    const size = this.store.weather.regions.size,
      p = this.camera.position,
      cx = Math.floor(p.x / size),
      cz = Math.floor(p.z / size),
      ctx = node.querySelector("canvas")!.getContext("2d")!;
    node.querySelector("span")!.textContent =
      `Cell ${this.region} · 1,536 m grid · ${this.store.weather.regions.count}/64 cached`;
    for (let z = -1; z <= 1; z++)
      for (let x = -1; x <= 1; x++) {
        const s = this.sample((cx + x + 0.5) * size, (cz + z + 0.5) * size);
        ctx.fillStyle =
          s.snow > 0.5
            ? "#a4bfc1"
            : s.precipitation > 0.5
              ? "#3e687d"
              : s.precipitation > 0.1
                ? "#628b94"
                : s.cloud > 0.6
                  ? "#7c8b87"
                  : "#b7be87";
        ctx.fillRect((x + 1) * 60, (z + 1) * 60, 59, 59);
        ctx.fillStyle = "#142e2b";
        ctx.font = "10px monospace";
        ctx.fillText(
          `${cx + x},${cz + z}`,
          (x + 1) * 60 + 3,
          (z + 1) * 60 + 15,
        );
      }
    ctx.fillStyle = "#fff4be";
    ctx.beginPath();
    ctx.arc(
      60 + (p.x / size - cx) * 60,
      60 + (p.z / size - cz) * 60,
      4,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  controls(gui: GUI): void {
    const settings = gui.addFolder("Weather & audio");
    const s = this.store.weather.settings,
      save = () => this.store.survival.onChange();
    settings
      .add(s, "quality", ["low", "medium", "high", "ultra"])
      .name("Weather quality")
      .onChange(save)
      .listen();
    settings
      .add(s, "intensity", 0.25, 2, 0.05)
      .name("Precipitation strength")
      .onChange(save)
      .listen();
    settings.add(s, "rendering").name("Render weather").onChange(save).listen();
    settings
      .add(s, "reducedFlashes")
      .name("Reduced lightning flashes")
      .onChange(save)
      .listen();
    settings
      .add(s, "volume", 0, 1, 0.05)
      .name("Game volume")
      .onChange(save)
      .listen();
    settings.add(s, "muted").name("Mute game audio").onChange(save).listen();
    settings.close();
    if (!import.meta.env.DEV) return;
    const debug = gui.addFolder("Weather workshop");
    debug
      .add(this.override, "condition", ["Automatic", ...conditions])
      .name("Preview condition")
      .listen();
    debug
      .add(this.override, "precipitation", -1, 1, 0.05)
      .name("Rain/snow (-1 auto)")
      .listen();
    debug
      .add(this.override, "cloud", -1, 1, 0.05)
      .name("Cloud cover (-1 auto)")
      .listen();
    debug
      .add(this.override, "wind", -1, 30, 1)
      .name("Wind m/s (-1 auto)")
      .listen();
    debug
      .add(this.override, "direction", -1, 360, 1)
      .name("Wind degrees (-1 auto)")
      .listen();
    debug
      .add(this.override, "snow", -1, 1, 0.05)
      .name("Snow cover (-1 auto)")
      .listen();
    debug
      .add(this.override, "speed", 1, 30, 1)
      .name("Preview time speed")
      .listen();
    debug.add(this, "region").name("Current region").listen().disable();
    debug.add(this, "cells").name("Show weather cells");
    debug
      .add(
        {
          trigger: () =>
            this.renderer.lightning.trigger(
              this.store.weather,
              this.camera,
              s.reducedFlashes,
              s.rendering,
              this.previewTime,
            ),
        },
        "trigger",
      )
      .name("Preview lightning");
    debug
      .add(
        {
          reset: () => {
            Object.assign(this.override, emptyWeatherOverride());
            this.previewOffset = 0;
          },
        },
        "reset",
      )
      .name("Clear previews");
    debug.close();
  }
  dispose(): void {
    this.renderer.dispose();
    this.webgpu.toneMappingExposure = this.baseExposure;
    this.animals.weatherAt = undefined;
    this.hud.remove();
    document.getElementById("weather-cell-debug")?.remove();
  }
}
