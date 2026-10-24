import * as THREE from "three/webgpu";
import { color, mix, positionWorld, sin, time } from "three/tsl";
import { waterSurfaceDetail } from "./WaterSurfaceDetail";

export class Water {
  readonly mesh: THREE.Mesh;
  private geometry = new THREE.PlaneGeometry(20000, 20000);
  private material = new THREE.MeshStandardNodeMaterial({
    roughness: 0.24,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  constructor(scene: THREE.Scene) {
    const { fresnel } = waterSurfaceDetail(this.material);
    const waves = sin(positionWorld.x.mul(0.065).add(time.mul(0.35)))
      .mul(sin(positionWorld.z.mul(0.08).sub(time.mul(0.25))))
      .mul(0.5)
      .add(0.5);
    this.material.colorNode = mix(
      color("#18505a"),
      color("#307d7c"),
      waves.mul(0.33),
    ).mul(fresnel.mul(-0.45).add(1));
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    scene.add(this.mesh);
  }
  update(camera: THREE.Camera, seaLevel: number): void {
    // A world-anchored plane avoids continuously translating shoreline geometry.
    // Recenter infrequently; shading already uses world coordinates.
    const x = Math.floor(camera.position.x / 256) * 256,
      z = Math.floor(camera.position.z / 256) * 256;
    if (
      this.mesh.position.x !== x ||
      this.mesh.position.y !== seaLevel ||
      this.mesh.position.z !== z
    )
      this.mesh.position.set(x, seaLevel, z);
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
