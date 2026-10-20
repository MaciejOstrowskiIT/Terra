import * as THREE from "three/webgpu";
import { color, mix, positionWorld, sin, time } from "three/tsl";

export class Water {
  readonly mesh: THREE.Mesh;
  private geometry = new THREE.PlaneGeometry(20000, 20000);
  private material = new THREE.MeshStandardNodeMaterial({
    roughness: 0.3,
    metalness: 0.15,
  });
  constructor(scene: THREE.Scene) {
    const waves = sin(positionWorld.x.mul(0.065).add(time.mul(0.35)))
      .mul(sin(positionWorld.z.mul(0.08).sub(time.mul(0.25))))
      .mul(0.5)
      .add(0.5);
    this.material.colorNode = mix(
      color("#347e7c"),
      color("#519b95"),
      waves.mul(0.33),
    );
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    scene.add(this.mesh);
  }
  update(camera: THREE.Camera, seaLevel: number): void {
    this.mesh.position.set(camera.position.x, seaLevel, camera.position.z);
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
