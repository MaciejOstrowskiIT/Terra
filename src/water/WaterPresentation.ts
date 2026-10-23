import * as THREE from "three/webgpu";
import type { WaterVolumeSystem } from "./WaterVolumeSystem";
import type { PlayerController } from "../player/PlayerController";
import { waterBiome } from "./WaterDefinitions";
import type { SceneFog } from "../world/SceneFog";

/** Reuses scene fog; underwater treatment adds no reflection or postprocessing pass. */
export class WaterPresentation {
  readonly overlay = document.createElement("div");
  private submerged = false;
  private veil = document.createElement("div");
  private crossing = document.createElement("div");

  constructor(private fog: SceneFog) {
    this.overlay.id = "water-status";
    this.overlay.setAttribute("role", "status");
    this.veil.id = "water-veil";
    this.crossing.id = "water-crossing";
    this.veil.setAttribute("aria-hidden", "true");
    this.crossing.setAttribute("aria-hidden", "true");
    document.body.append(this.veil, this.crossing, this.overlay);
  }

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
      this.crossing.className = inside ? "entering" : "leaving";
    }
    const oxygen = Math.ceil(p.stats.oxygen);
    this.overlay.hidden =
      !inside && !p.swimming.active && oxygen >= p.stats.maxOxygen;
    const label = `${inside ? "DIVING" : p.swimming.active ? "SWIMMING" : "BREATHING"} · Oxygen ${oxygen} / ${Math.round(p.stats.maxOxygen)}${oxygen < 25 ? " · Surface now!" : ""} · Space ↑ · C / Ctrl ↓ · Shift swim faster`;
    if (this.overlay.textContent !== label) this.overlay.textContent = label;
    this.overlay.classList.toggle("low-oxygen", oxygen < 25);
    return inside;
  }

  dispose(): void {
    this.overlay.remove();
    this.veil.remove();
    this.crossing.remove();
    document.body.classList.remove("underwater");
  }
}
