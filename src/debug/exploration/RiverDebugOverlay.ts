import * as THREE from "three/webgpu";
import type { World } from "../../world/World";
import { ContinentalGenerator } from "../../world/ContinentalGenerator";
import { RiverHydrology } from "../../world/RiverHydrology";

export class RiverDebugOverlay {
  private lineGeometry = new THREE.BufferGeometry();
  private lineMaterial = new THREE.LineBasicNodeMaterial({
    color: "#82d2e0",
    depthTest: false,
  });
  private lines = new THREE.LineSegments(this.lineGeometry, this.lineMaterial);
  private key = "";
  constructor(private world: World) {
    this.lines.visible = false;
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 50;
    world.scene.add(this.lines);
  }
  invalidate(): void {
    this.key = "";
  }
  update(
    p: THREE.Vector3,
    region: ReturnType<World["generator"]["region"]>,
    impl: World["generator"]["implementation"],
    seedKey: string,
  ): void {
    const key = `${seedKey}:${region?.id}:${this.world.config.riverView}`;
    this.lines.visible = Boolean(this.world.config.riverView && region);
    if (key === this.key) return;
    this.key = key;
    const points: number[] = [];
    if (this.lines.visible && impl instanceof ContinentalGenerator) {
      const r = impl.regions.get(p.x, p.z);
      for (const edge of r.edges) {
        if (impl.hydrology instanceof RiverHydrology) {
          let previous = impl.hydrology.centerAt(edge, 0);
          for (let i = 1; i <= 20; i++) {
            const next = impl.hydrology.centerAt(edge, i / 20);
            const a = impl.hydrology.profile(edge, previous.x, previous.z),
              b = impl.hydrology.profile(edge, next.x, next.z);
            points.push(a.x, a.level + 0.4, a.z, b.x, b.level + 0.4, b.z);
            previous = next;
          }
        } else
          points.push(
            edge.ax,
            edge.ah + 0.4,
            edge.az,
            edge.bx,
            edge.bh + 0.4,
            edge.bz,
          );
      }
      for (const lake of r.waterBodies)
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2,
            b = ((i + 1) / 24) * Math.PI * 2;
          points.push(
            lake.x + Math.cos(a) * lake.rx,
            lake.level + 0.4,
            lake.z + Math.sin(a) * lake.rz,
            lake.x + Math.cos(b) * lake.rx,
            lake.level + 0.4,
            lake.z + Math.sin(b) * lake.rz,
          );
        }
    }
    this.lineGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(points, 3),
    );
  }
  dispose(): void {
    this.lines.removeFromParent();
    this.lineGeometry.dispose();
    this.lineMaterial.dispose();
  }
}
