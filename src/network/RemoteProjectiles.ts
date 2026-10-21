import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { NetworkWorld } from "./State";
/** Visual projection only: impact and damage are resolved by ServerCombat. */
export class RemoteProjectiles {
  private arrows: THREE.InstancedMesh;
  private shots = new Map<
    string,
    { position: THREE.Vector3; target: THREE.Vector3; velocity: THREE.Vector3 }
  >();
  private dummy = new THREE.Object3D();
  private up = new THREE.Vector3(0, 1, 0);
  constructor(private scene: THREE.Scene) {
    const shaft = new THREE.CylinderGeometry(0.018, 0.018, 0.65, 4),
      tip = new THREE.ConeGeometry(0.055, 0.14, 4);
    tip.translate(0, 0.39, 0);
    const geometry = mergeGeometries([shaft, tip]);
    shaft.dispose();
    tip.dispose();
    this.arrows = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshStandardNodeMaterial({ color: "#b6a17a", roughness: 0.8 }),
      64,
    );
    this.arrows.count = 0;
    this.arrows.frustumCulled = false;
    scene.add(this.arrows);
  }
  snapshot(world: NetworkWorld): void {
    for (const [id, p] of world.projectiles) {
      let shot = this.shots.get(id);
      if (!shot) {
        shot = {
          position: new THREE.Vector3(p.x, p.y, p.z),
          target: new THREE.Vector3(),
          velocity: new THREE.Vector3(),
        };
        this.shots.set(id, shot);
      }
      shot.target.set(p.x, p.y, p.z);
      shot.velocity.set(p.vx, p.vy, p.vz).normalize();
    }
    for (const id of this.shots.keys())
      if (!world.projectiles.has(id)) this.shots.delete(id);
  }
  update(dt: number): void {
    let i = 0;
    for (const shot of this.shots.values()) {
      if (i === 64) break;
      shot.position.lerp(shot.target, 1 - Math.exp(-25 * dt));
      this.dummy.position.copy(shot.position);
      this.dummy.quaternion.setFromUnitVectors(this.up, shot.velocity);
      this.dummy.updateMatrix();
      this.arrows.setMatrixAt(i++, this.dummy.matrix);
    }
    this.arrows.count = i;
    if (i) this.arrows.instanceMatrix.needsUpdate = true;
  }
  dispose(): void {
    this.scene.remove(this.arrows);
    this.arrows.geometry.dispose();
    (this.arrows.material as THREE.Material).dispose();
    this.arrows.dispose();
    this.shots.clear();
  }
}
