import type * as THREE from "three/webgpu";
import type { SceneInspector } from "./SceneInspector";
import { weatherUniforms } from "../weather/WeatherUniforms";
export const isolationFeatures: Record<string, string> = {
  decorations: "Terrain decorations (visual)",
  trees: "Trees (visual)",
  grass: "Grass (visual)",
  rocks: "Rocks (visual)",
  wildlife: "Wildlife (visual)",
  wildlifeAI: "Wildlife AI/navigation (simulation)",
  precipitation: "Rain + snow (visual)",
  rain: "Rain batch (visual)",
  snow: "Snow batch (visual)",
  clouds: "Clouds (visual)",
  lightning: "Lightning visuals",
  shadows: "Shadows (visual)",
  water: "Water (visual)",
  caveDecorations: "Cave decorations (visual)",
  buildingDecorations: "Building flames/effects (visual)",
  lights: "Dynamic lights (visual)",
  fog: "Fog (visual)",
  wind: "Vegetation wind (visual)",
  wet: "Wet/snow surfaces (visual)",
};
export class IsolationController {
  readonly hidden = new Set<string>();
  private restores: {
    object: Record<PropertyKey, unknown> | null;
    key: PropertyKey;
    value: unknown;
  }[] = [];
  private restoreCount = 0;
  constructor(
    private inspector: SceneInspector,
    private scene: THREE.Scene,
    private renderer: THREE.WebGPURenderer,
    private snow: () => boolean,
  ) {}
  set(feature: string, disabled: boolean): void {
    if (!Object.hasOwn(isolationFeatures, feature))
      throw new Error("Unsupported isolation feature");
    if (disabled) this.hidden.add(feature);
    else this.hidden.delete(feature);
  }
  snapshot(): string[] {
    return [...this.hidden];
  }
  restore(features: readonly string[]): void {
    this.restoreFrame();
    this.hidden.clear();
    features.forEach((f) => this.hidden.add(f));
  }
  restoreFrame(): void {
    while (this.restoreCount) {
      const r = this.restores[--this.restoreCount];
      if (r.object) r.object[r.key] = r.value;
      r.object = null;
      r.value = undefined;
    }
  }
  private change<T extends object, K extends keyof T>(
    object: T,
    key: K,
    value: T[K],
  ): void {
    const index = this.restoreCount++,
      r =
        this.restores[index] ??
        (this.restores[index] = { object: null, key: "", value: undefined });
    r.object = object as Record<PropertyKey, unknown>;
    r.key = key;
    r.value = object[key];
    object[key] = value;
  }
  apply(): void {
    this.restoreFrame();
    if (!this.hidden.size) return;
    for (const row of this.inspector.rows) {
      const object = this.inspector.objects.get(row.id);
      if (!object) continue;
      const feature = row.feature,
        hide =
          this.hidden.has(feature) ||
          (this.hidden.has("decorations") &&
            ["trees", "grass", "rocks", "decorations"].includes(feature)) ||
          (this.hidden.has("wildlife") && row.category === "Wildlife") ||
          (this.hidden.has("water") && row.category === "Water") ||
          (feature === "precipitation" &&
            ((this.hidden.has("rain") && !this.snow()) ||
              (this.hidden.has("snow") && this.snow())));
      if (hide) this.change(object, "visible", false);
      const light = object as THREE.Light;
      if (
        this.hidden.has("lights") &&
        light.isLight &&
        ["PointLight", "SpotLight"].includes(light.type)
      )
        this.change(light, "intensity", 0);
    }
    if (this.hidden.has("shadows"))
      this.change(this.renderer.shadowMap, "enabled", false);
    if (this.hidden.has("fog")) this.change(this.scene, "fog", null);
    if (this.hidden.has("wind"))
      this.change(weatherUniforms.windQuality, "value", 0);
    if (this.hidden.has("wet"))
      this.change(weatherUniforms.surfaces, "value", 0);
  }
  dispose(): void {
    this.restoreFrame();
    this.hidden.clear();
    this.restores = [];
  }
}
