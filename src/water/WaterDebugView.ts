import * as THREE from "three/webgpu";
import type { World } from "../world/World";
import { ContinentalGenerator } from "../world/ContinentalGenerator";
import { RiverHydrology } from "../world/RiverHydrology";
import type { WaterVolumeSystem } from "./WaterVolumeSystem";
import type { PlayerController } from "../player/PlayerController";
/** One bounded reusable line buffer; only updated while a debug option is visible. */
export class WaterDebugView {
  options = {
    centerlines: false,
    flow: false,
    profiles: false,
    volumes: false,
    submersion: false,
    fishingZones: false,
  };
  diagnostics = {
    type: "dry",
    depth: 0,
    surface: 0,
    oxygen: 100,
    state: "Standing",
    gpu: "Water pass: N/A (shared main render pass)",
  };
  private geometry = new THREE.BufferGeometry();
  private vertices = new Float32Array(4096 * 3);
  private material = new THREE.LineBasicNodeMaterial({
    color: "#70e9d6",
    depthTest: false,
  });
  private mesh: THREE.LineSegments;
  private elapsed = 1;
  constructor(scene: THREE.Scene) {
    this.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.vertices, 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    this.mesh = new THREE.LineSegments(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  update(
    dt: number,
    world: World,
    p: PlayerController,
    water: WaterVolumeSystem,
  ): void {
    this.mesh.visible = Object.values(this.options).some(Boolean);
    if (!this.mesh.visible) return;
    this.elapsed += dt;
    if (this.elapsed < 0.5) return;
    this.elapsed = 0;
    const s = water.query(p.position.x, p.position.y, p.position.z);
    Object.assign(this.diagnostics, {
      type: s.waterType,
      depth: Number(s.depth.toFixed(2)),
      surface: Number(s.surfaceHeight.toFixed(2)),
      oxygen: Math.ceil(p.stats.oxygen),
      state: p.state,
    });
    let count = 0;
    const line = (a: number[], b: number[]) => {
      if (count + 6 > this.vertices.length) return;
      this.vertices.set(a, count);
      this.vertices.set(b, count + 3);
      count += 6;
    };
    const g = world.generator.implementation;
    if (
      g instanceof ContinentalGenerator &&
      g.hydrology instanceof RiverHydrology
    ) {
      const h = g.hydrology,
        cx = Math.floor(p.position.x / h.spacing),
        cz = Math.floor(p.position.z / h.spacing);
      for (let z = -1; z <= 1; z++)
        for (let x = -1; x <= 1; x++) {
          const r = h.feature(cx + x, cz + z).river;
          if (!r) continue;
          let previous: number[] | null = null;
          for (let i = 0; i <= 16; i++) {
            const t = i / 16,
              q = h.profile(
                r,
                r.ax + (r.bx - r.ax) * t,
                r.az + (r.bz - r.az) * t,
              ),
              a = [q.x, q.level + 0.12, q.z];
            if (previous && this.options.centerlines) line(previous, a);
            previous = a;
            if (i % 4 === 0) {
              if (this.options.flow)
                line(a, [
                  q.x + q.vx * q.speed * 4,
                  q.level + 0.12,
                  q.z + q.vz * q.speed * 4,
                ]);
              if (this.options.profiles) {
                line(
                  [
                    q.x - (q.vz * q.width) / 2,
                    q.level,
                    q.z + (q.vx * q.width) / 2,
                  ],
                  [
                    q.x + (q.vz * q.width) / 2,
                    q.level,
                    q.z - (q.vx * q.width) / 2,
                  ],
                );
                line(a, [q.x, q.level - q.depth, q.z]);
              }
            }
          }
        }
    }
    if (
      s.depth &&
      Number.isFinite(s.surfaceHeight) &&
      (this.options.volumes || this.options.fishingZones)
    ) {
      for (let i = 0; i < 24; i++) {
        const a = (i * Math.PI) / 12,
          b = ((i + 1) * Math.PI) / 12,
          r = this.options.fishingZones ? 24 : 1;
        line(
          [
            p.position.x + Math.cos(a) * r,
            s.surfaceHeight,
            p.position.z + Math.sin(a) * r,
          ],
          [
            p.position.x + Math.cos(b) * r,
            s.surfaceHeight,
            p.position.z + Math.sin(b) * r,
          ],
        );
      }
      line(
        [p.position.x, s.surfaceHeight, p.position.z],
        [p.position.x, s.bottomHeight, p.position.z],
      );
    }
    this.geometry.setDrawRange(0, count / 3);
    this.geometry.getAttribute("position").needsUpdate = true;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
