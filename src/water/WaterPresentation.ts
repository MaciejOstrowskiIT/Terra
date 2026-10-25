import { uiBindings } from "../ui/react/bridge/UIBindings";
import * as THREE from "three/webgpu";
import type { WaterVolumeSystem } from "./WaterVolumeSystem";
import type { PlayerController } from "../player/PlayerController";
import { waterBiome } from "./WaterDefinitions";
import type { SceneFog } from "../world/SceneFog";

/** Reuses scene fog; underwater treatment adds no reflection or postprocessing pass. */
export class WaterPresentation {
  get overlay(): HTMLElement | null {
    return document.getElementById("water-status");
  }
  private submerged = false;

  constructor(private fog: SceneFog) {}

  update(
    camera: THREE.Camera,
    p: PlayerController,
    water: Pick<WaterVolumeSystem, "query">,
  ): boolean {
    const s = water.query(
      camera.position.x,
      camera.position.y,
      camera.position.z,
    );
    // Hysteresis prevents repeated flashes/audio toggles while bobbing on the plane.
    const inside =
      s.depth > 0 &&
      camera.position.y >= s.bottomHeight - 0.1 &&
      camera.position.y < s.surfaceHeight + (this.submerged ? 0.06 : -0.04);
    if (inside) this.fog.underwater(waterBiome(s.waterType)?.clarity ?? 14);
    if (inside !== this.submerged) {
      this.submerged = inside;
      document.body.classList.toggle("underwater", inside);
      uiBindings.class("water-crossing", "entering", inside);
      uiBindings.class("water-crossing", "leaving", !inside);
    }
    const oxygen = Math.ceil(p.stats.oxygen);
    uiBindings.hidden(
      "water-status",
      !inside && !p.swimming.active && oxygen >= p.stats.maxOxygen,
    );
    const label = `${inside ? "DIVING" : p.swimming.active ? "SWIMMING" : "BREATHING"} · Oxygen ${oxygen} / ${Math.round(p.stats.maxOxygen)}${oxygen < 25 ? " · Surface now!" : ""} · Space ↑ · C / Ctrl ↓ · Shift swim faster`;
    uiBindings.text("water-status", label);
    uiBindings.class("water-status", "low-oxygen", oxygen < 25);
    return inside;
  }

  dispose(): void {
    uiBindings.hidden("water-status", true);
    uiBindings.class("water-crossing", "entering", false);
    uiBindings.class("water-crossing", "leaving", false);
    document.body.classList.remove("underwater");
  }
}
