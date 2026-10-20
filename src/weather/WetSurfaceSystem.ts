import type { BuildingService } from "../building/BuildingService";
import type { WeatherSimulation } from "./WeatherSimulation";
import { surfaceHistory } from "./SnowAccumulationSystem";
import { rasterizeRoofCover } from "./WeatherExposure";
import { fieldTexture, coverTexture, weatherUniforms } from "./WeatherUniforms";
export class WetSurfaceSystem {
  private elapsed = 3;
  private coverElapsed = 1;
  private tile = "";
  private revision = -1;
  private coverKey = "";
  private staging = new Uint8Array(5 * 5 * 4);
  private cursor = 25;
  private pendingKey = "";
  private pendingX = 0;
  private pendingZ = 0;
  private pendingTime = 0;
  private pendingSnow = -1;
  private pendingRain = -1;
  update(
    dt: number,
    x: number,
    z: number,
    sim: WeatherSimulation,
    buildings: BuildingService,
    previewSnow = -1,
    previewRain = -1,
    previewTime = sim.time,
  ): void {
    this.elapsed += dt;
    this.coverElapsed += dt;
    const ox = Math.floor(x / 512) * 512 - 1024,
      oz = Math.floor(z / 512) * 512 - 1024,
      key = `${sim.key}:${ox},${oz}:${Math.floor(previewTime / 15)}:${previewSnow}:${previewRain}`;
    if (this.cursor === 25 && key !== this.tile && this.elapsed >= 2) {
      this.elapsed = 0;
      this.pendingKey = key;
      this.pendingX = ox;
      this.pendingZ = oz;
      this.pendingTime = previewTime;
      this.pendingSnow = previewSnow;
      this.pendingRain = previewRain;
      this.cursor = 0;
    }
    // At most 72 historical samples per frame. Commit the completed field and its origin together.
    if (this.cursor < 25) {
      const end = Math.min(25, this.cursor + 3);
      for (; this.cursor < end; this.cursor++) {
        const ix = this.cursor % 5,
          iz = Math.floor(this.cursor / 5),
          s = surfaceHistory(
            sim,
            this.pendingX + ix * 512,
            this.pendingZ + iz * 512,
            this.pendingTime,
          ),
          i = this.cursor * 4;
        this.staging[i] = Math.round(
          (this.pendingRain >= 0
            ? Math.max(s.wetness, this.pendingRain * 0.8)
            : s.wetness) * 255,
        );
        this.staging[i + 1] = Math.round(
          (this.pendingSnow >= 0 ? this.pendingSnow : s.snow) * 255,
        );
        this.staging[i + 3] = 255;
      }
      if (this.cursor === 25) {
        (fieldTexture.image.data as Uint8Array).set(this.staging);
        weatherUniforms.fieldOrigin.value.set(this.pendingX, this.pendingZ);
        this.tile = this.pendingKey;
        fieldTexture.needsUpdate = true;
      }
    }
    const cx = Math.floor(x / 4) * 4 - 64,
      cz = Math.floor(z / 4) * 4 - 64,
      coverKey = `${cx},${cz}`;
    if (
      this.coverElapsed >= 0.5 &&
      (coverKey !== this.coverKey || this.revision !== buildings.revision)
    ) {
      this.coverElapsed = 0;
      this.coverKey = coverKey;
      this.revision = buildings.revision;
      weatherUniforms.coverOrigin.value.set(cx, cz);
      rasterizeRoofCover(
        buildings,
        coverTexture.image.data as Float32Array,
        cx,
        cz,
        64,
        128,
      );
      coverTexture.needsUpdate = true;
    }
  }
  reset(): void {
    this.tile = "";
    this.coverKey = "";
    this.revision = -1;
    this.elapsed = 3;
    this.coverElapsed = 1;
    this.cursor = 25;
    (fieldTexture.image.data as Uint8Array).fill(0);
    fieldTexture.needsUpdate = true;
  }
}
