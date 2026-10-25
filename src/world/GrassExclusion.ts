import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";
import { buildingRegistry } from "../building/BuildingRegistry";
import type { BuildingService } from "../building/BuildingService";
/** Small conservative occupancy mask, updated on building edits or 32 m camera crossings. */
export class GrassExclusion {
  readonly pixels = new Uint8Array(128 * 128);
  readonly texture = new THREE.DataTexture(
    this.pixels,
    128,
    128,
    THREE.RedFormat,
  );
  readonly origin = uniform(new THREE.Vector2(-128, -128));
  private revision = -1;
  constructor() {
    this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    this.texture.needsUpdate = true;
  }
  update(position: THREE.Vector3, buildings?: BuildingService): void {
    const x = Math.floor(position.x / 32) * 32 - 128,
      z = Math.floor(position.z / 32) * 32 - 128;
    if (
      this.revision === (buildings?.revision ?? 0) &&
      this.origin.value.x === x &&
      this.origin.value.y === z
    )
      return;
    this.revision = buildings?.revision ?? 0;
    this.origin.value.set(x, z);
    this.pixels.fill(0);
    for (const p of buildings?.pieces.values() ?? []) {
      const d = buildingRegistry.get(p.type);
      if (
        !d ||
        !(
          d.foundation ||
          p.type === "floor" ||
          p.type === "triangle-floor" ||
          d.opening
        )
      )
        continue;
      const radius =
        Math.max(...d.footprint.map((v) => Math.hypot(v[0], v[1]))) + 1;
      if (
        p.position[0] + radius < x ||
        p.position[0] - radius > x + 256 ||
        p.position[2] + radius < z ||
        p.position[2] - radius > z + 256
      )
        continue;
      const minX = Math.max(0, Math.floor((p.position[0] - radius - x) / 2)),
        maxX = Math.min(127, Math.floor((p.position[0] + radius - x) / 2));
      const minZ = Math.max(0, Math.floor((p.position[2] - radius - z) / 2)),
        maxZ = Math.min(127, Math.floor((p.position[2] + radius - z) / 2));
      for (let iz = minZ; iz <= maxZ; iz++)
        for (let ix = minX; ix <= maxX; ix++) {
          const dx = x + ix * 2 + 1 - p.position[0],
            dz = z + iz * 2 + 1 - p.position[2];
          if (Math.hypot(dx, dz) <= radius) this.pixels[iz * 128 + ix] = 255;
        }
    }
    this.texture.needsUpdate = true;
  }
  invalidate(): void {
    this.revision = -1;
  }
  dispose(): void {
    this.texture.dispose();
  }
}
