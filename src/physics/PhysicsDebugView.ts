import * as THREE from "three/webgpu";
import type { PhysicsWorld } from "./PhysicsWorld";

export class PhysicsDebugView {
  enabled = false;
  private geometry = new THREE.BufferGeometry();
  private material = new THREE.LineBasicNodeMaterial({
    vertexColors: true,
    depthTest: false,
  });
  private lines = new THREE.LineSegments(this.geometry, this.material);
  private elapsed = 0;
  constructor(
    scene: THREE.Scene,
    private physics: PhysicsWorld,
  ) {
    this.lines.visible = false;
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 10;
    scene.add(this.lines);
  }
  update(dt: number): void {
    if (!this.enabled) {
      this.lines.visible = false;
      return;
    }
    this.elapsed += dt;
    if (this.elapsed < 0.1 && this.geometry.getAttribute("position")) {
      this.lines.visible = true;
      return;
    }
    this.elapsed = 0;
    const { vertices, colors } = this.physics.world.debugRender();
    // Reuse GPU allocations between updates; grow only when necessary.
    let position = this.geometry.getAttribute("position") as
      THREE.BufferAttribute | undefined;
    let color = this.geometry.getAttribute("color") as
      THREE.BufferAttribute | undefined;
    if (
      !position ||
      position.array.length < vertices.length ||
      !color ||
      color.array.length < colors.length
    ) {
      this.geometry.dispose();
      this.geometry = new THREE.BufferGeometry();
      this.lines.geometry = this.geometry;
      position = new THREE.BufferAttribute(
        new Float32Array(Math.max(vertices.length, 1536)),
        3,
      ).setUsage(THREE.DynamicDrawUsage);
      color = new THREE.BufferAttribute(
        new Float32Array(Math.max(colors.length, 2048)),
        4,
      ).setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute("position", position);
      this.geometry.setAttribute("color", color);
    }
    (position.array as Float32Array).set(vertices);
    (color.array as Float32Array).set(colors);
    position.needsUpdate = true;
    color.needsUpdate = true;
    this.geometry.setDrawRange(0, vertices.length / 3);
    this.lines.visible = true;
  }
  dispose(): void {
    this.lines.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
