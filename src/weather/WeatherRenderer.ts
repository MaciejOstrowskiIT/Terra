import * as THREE from "three/webgpu";
import { CloudSystem } from "./CloudSystem";
import { PrecipitationSystem } from "./PrecipitationSystem";
import { WetSurfaceSystem } from "./WetSurfaceSystem";
import { LightningSystem } from "./LightningSystem";
import { WeatherAudioSystem } from "./WeatherAudioSystem";
import {
  weatherPresets,
  type WeatherSample,
  type WeatherOverride,
} from "./WeatherState";
import { weatherUniforms, fieldTexture, coverTexture } from "./WeatherUniforms";
import type { World } from "../world/World";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { BuildingService } from "../building/BuildingService";
import type { AnimalAudio } from "../wildlife/AnimalAudio";
import type { WeatherSimulation } from "./WeatherSimulation";
export class WeatherRenderer {
  underground = false;
  private workload = 1;
  readonly lightning: LightningSystem;
  private clouds: CloudSystem;
  readonly precipitation: PrecipitationSystem;
  private surfaces = new WetSurfaceSystem();
  private audio: WeatherAudioSystem;
  constructor(
    private world: World,
    private camera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    private buildings: BuildingService,
    private sharedAudio: AnimalAudio,
  ) {
    this.clouds = new CloudSystem(world.scene);
    this.precipitation = new PrecipitationSystem(
      world.scene,
      physics,
      buildings,
      () => world.generator,
    );
    this.lightning = new LightningSystem(world.scene);
    this.audio = new WeatherAudioSystem(sharedAudio);
    this.lightning.onThunder = (d) => {
      if (!this.underground) this.audio.thunder(d);
    };
  }
  reset(sim: WeatherSimulation): void {
    this.precipitation.reset(sim.key);
    this.surfaces.reset();
    this.lightning.reset(sim);
  }
  update(
    dt: number,
    sample: WeatherSample,
    sim: WeatherSimulation,
    time: number,
    override: WeatherOverride,
    active: boolean,
    indoor: boolean,
    hour: number,
  ): void {
    this.workload +=
      ((dt > 0.04 ? 0.45 : 1) - this.workload) * Math.min(1, dt * 0.4);
    const settings = sim.settings,
      preset = weatherPresets[settings.quality],
      enabled = settings.rendering;
    this.sharedAudio.setVolume(settings.volume, settings.muted);
    weatherUniforms.rain.value = this.underground ? 0 : sample.precipitation;
    weatherUniforms.seaLevel.value = this.world.generator.config.seaLevel;
    weatherUniforms.clock.value = time;
    weatherUniforms.wind.value.set(sample.windX, sample.windZ);
    weatherUniforms.windQuality.value = enabled ? preset.wind : 0;
    weatherUniforms.surfaces.value =
      enabled && !this.underground ? preset.surfaces : 0;
    weatherUniforms.puddles.value = preset.puddles;
    weatherUniforms.daylight.value =
      0.05 + Math.max(0, Math.sin(((hour - 6) / 24) * Math.PI * 2)) * 0.95;
    this.surfaces.update(
      dt,
      this.camera.position.x,
      this.camera.position.z,
      sim,
      this.buildings,
      override.snow,
      override.condition === "Automatic" && override.precipitation < 0
        ? -1
        : sample.precipitation,
      time,
    );
    this.clouds.update(
      sample,
      time,
      this.camera,
      preset.clouds,
      hour,
      enabled && !this.underground,
    );
    this.precipitation.update(
      sample,
      time,
      this.camera,
      Math.floor(preset.particles * this.workload),
      enabled && !this.underground,
    );
    this.lightning.update(
      sim,
      this.camera,
      time,
      settings.reducedFlashes,
      enabled && !this.underground,
      dt,
    );
    this.audio.update(
      sample,
      indoor,
      active && !this.underground,
      ["Forest", "Pine Forest", "Autumn Forest"].includes(
        this.world.generator.biomes.sample(
          this.camera.position.x,
          this.camera.position.z,
          this.camera.position.y,
          0,
        ).name,
      ),
    );
    this.world.atmosphere = enabled
      ? {
          cloud: sample.cloud,
          fog: sample.fog,
          humidity: sample.humidity,
          flash: this.lightning.flash,
        }
      : null;
  }
  async warm(renderer: THREE.WebGPURenderer): Promise<void> {
    await this.precipitation.warm(renderer, this.camera, this.world.scene);
    await this.lightning.warm(renderer, this.camera, this.world.scene);
  }
  dispose(): void {
    this.clouds.dispose();
    this.precipitation.dispose();
    this.lightning.dispose();
    this.audio.dispose();
    fieldTexture.dispose();
    coverTexture.dispose();
    weatherUniforms.surfaces.value = 0;
    weatherUniforms.windQuality.value = 0;
    this.world.atmosphere = null;
  }
}
