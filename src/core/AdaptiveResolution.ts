import type { WebGPURenderer } from "three/webgpu";
import type { WorldConfig } from "../world/types";
const preferenceKey = "terra-graphics-v1";
export function restoreGraphicsPreferences(config: WorldConfig): void {
  if (
    typeof matchMedia === "function" &&
    matchMedia("(any-pointer: coarse)").matches
  ) {
    config.grassDensity = 0.6;
    config.grassDistance = 40;
  }
  try {
    const value = JSON.parse(localStorage.getItem(preferenceKey) ?? "null");
    if (!value || typeof value !== "object") return;
    for (const [key, min, max] of [
      ["renderDistance", 2, 64],
      ["detailDistance", 2, 6],
      ["simulationDistance", 96, 256],
      ["objectDetail", 0.5, 1.5],
      ["renderScale", 0.5, 1],
      ["grassDensity", 0, 2],
      ["grassDistance", 16, 96],
    ] as const) {
      const n = value[key];
      if (typeof n === "number" && Number.isFinite(n))
        config[key] =
          key === "renderScale" ||
          key === "objectDetail" ||
          key === "grassDensity"
            ? Math.max(min, Math.min(max, n))
            : Math.round(Math.max(min, Math.min(max, n)));
    }
    for (const key of ["grassEnabled", "grassWind"] as const)
      if (typeof value[key] === "boolean") config[key] = value[key];
    if (typeof value.adaptiveQuality === "boolean")
      config.adaptiveQuality = value.adaptiveQuality;
    if ([30, 45, 60].includes(value.targetFPS))
      config.targetFPS = value.targetFPS;
  } catch {
    /* Unavailable/corrupt preferences leave the defaults intact. */
  }
}
export function saveGraphicsPreferences(config: WorldConfig): void {
  try {
    localStorage.setItem(
      preferenceKey,
      JSON.stringify({
        renderDistance: config.renderDistance,
        detailDistance: config.detailDistance,
        simulationDistance: config.simulationDistance,
        objectDetail: config.objectDetail,
        renderScale: config.renderScale,
        grassEnabled: config.grassEnabled,
        grassDensity: config.grassDensity,
        grassDistance: config.grassDistance,
        grassWind: config.grassWind,
        adaptiveQuality: config.adaptiveQuality,
        targetFPS: config.targetFPS,
      }),
    );
  } catch {}
}
/** Slow, hysteretic GPU-quality adjustment. It never changes the seed, physics, AI or chosen view radius. */
export class AdaptiveResolution {
  readonly diagnostics = { scale: "100%", frameTime: "—" };
  private scale = 1;
  private applied = -1;
  private elapsed = 0;
  private sum = 0;
  private samples = 0;
  private stable = 0;
  private cooldown = 0;
  private lastMode = "";
  constructor(
    private renderer: WebGPURenderer,
    private config: WorldConfig,
  ) {
    this.apply();
  }
  private apply(): void {
    const pixelRatio = Math.min(devicePixelRatio || 1, 1.7) * this.scale;
    if (Math.abs(pixelRatio - this.applied) > 0.015) {
      this.renderer.setPixelRatio(pixelRatio);
      this.applied = pixelRatio;
    }
    this.diagnostics.scale = `${Math.round(this.scale * 100)}% · DPR ${pixelRatio.toFixed(2)}`;
  }
  update(dt: number, active: boolean): void {
    const max = Math.max(0.5, Math.min(1, this.config.renderScale ?? 1)),
      mode = `${this.config.adaptiveQuality}:${this.config.targetFPS}:${max}`;
    if (mode !== this.lastMode) {
      this.lastMode = mode;
      this.scale = max;
      this.elapsed = 0;
      this.sum = 0;
      this.samples = 0;
      this.stable = 0;
      this.cooldown = 2;
    }
    if (!this.config.adaptiveQuality) {
      this.scale = max;
      this.apply();
      return;
    }
    this.apply();
    if (!active) {
      this.elapsed = 0;
      this.sum = 0;
      this.samples = 0;
      return;
    }
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.elapsed += dt;
    this.sum += Math.min(dt, 0.08);
    this.samples++;
    if (this.elapsed < 2 || this.samples < 20) return;
    const average = (this.sum / this.samples) * 1000,
      target = 1000 / (this.config.targetFPS ?? 60);
    this.diagnostics.frameTime = `${average.toFixed(1)} ms`;
    this.elapsed = 0;
    this.sum = 0;
    this.samples = 0;
    if (this.cooldown > 0) return;
    if (average > target * 1.13 && this.scale > Math.min(max, 0.6)) {
      this.scale = Math.max(Math.min(max, 0.6), this.scale - 0.1);
      this.cooldown = 3;
      this.stable = 0;
    } else if (average < target * 1.03 && this.scale < max) {
      if (++this.stable >= 3) {
        this.scale = Math.min(max, this.scale + 0.05);
        this.cooldown = 4;
        this.stable = 0;
      }
    } else this.stable = 0;
    this.apply();
  }
}
