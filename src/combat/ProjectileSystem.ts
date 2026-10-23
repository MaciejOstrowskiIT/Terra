import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec3 } from "../building/BuildingRegistry";
import type { HitboxSystem, CombatHit } from "./HitboxSystem";
import type { DamageEvent } from "./CombatTypes";
import { arrowSurvivesShot } from "./ArrowRecovery";
interface Projectile {
  live: boolean;
  position: THREE.Vector3;
  previous: THREE.Vector3;
  velocity: THREE.Vector3;
  age: number;
  event: DamageEvent;
  recoverable: boolean;
}
export class ProjectileSystem {
  readonly config = { capacity: 24, lifetime: 10, gravity: 9.81 };
  private projectiles: Projectile[] = [];
  private mesh: THREE.InstancedMesh;
  private geometry: THREE.BufferGeometry;
  private material = new THREE.MeshStandardNodeMaterial({
    color: "#c8b38b",
    roughness: 1,
  });
  private dummy = new THREE.Object3D();
  private up = new THREE.Vector3(0, 1, 0);
  private direction = new THREE.Vector3();
  onImpact: (hit: CombatHit, event: DamageEvent) => void = () => {};
  onRecover: (position: Vec3, item: string, direction: Vec3) => void = () => {};
  constructor(
    scene: THREE.Scene,
    private hitboxes: HitboxSystem,
  ) {
    const shaft = new THREE.CylinderGeometry(
        0.012,
        0.012,
        0.65,
        5,
      ).toNonIndexed(),
      head = new THREE.ConeGeometry(0.035, 0.12, 4)
        .translate(0, 0.37, 0)
        .toNonIndexed();
    this.geometry = mergeGeometries([shaft, head])!;
    shaft.dispose();
    head.dispose();
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, 1024);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    for (let i = 0; i < this.config.capacity; i++)
      this.projectiles.push({
        live: false,
        position: new THREE.Vector3(),
        previous: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        age: 0,
        event: {} as DamageEvent,
        recoverable: false,
      });
  }
  get available(): boolean {
    return this.projectiles.some((p) => !p.live);
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ): Promise<void> {
    this.dummy.position.set(0, 0, 0);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(0, this.dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = true;
    this.mesh.count = 1;
    try {
      await renderer.compileAsync(this.mesh, camera, scene);
    } finally {
      this.mesh.count = 0;
      this.mesh.visible = false;
      this.dummy.scale.setScalar(1);
    }
  }
  get count(): number {
    return this.projectiles.reduce((n, p) => n + Number(p.live), 0);
  }
  spawn(position: Vec3, velocity: Vec3, event: DamageEvent): boolean {
    const p = this.projectiles.find((p) => !p.live);
    if (!p) return false;
    p.live = true;
    p.position.set(...position);
    p.previous.copy(p.position);
    p.velocity.set(...velocity);
    p.age = 0;
    p.event = event;
    p.recoverable = arrowSurvivesShot();
    return true;
  }
  step(dt: number): void {
    for (const p of this.projectiles) {
      if (!p.live) continue;
      p.age += dt;
      if (p.age >= this.config.lifetime) {
        p.live = false;
        continue;
      }
      p.previous.copy(p.position);
      p.velocity.y -= this.config.gravity * dt;
      p.position.addScaledVector(p.velocity, dt);
      const hit = this.hitboxes.trace(
        [p.previous.x, p.previous.y, p.previous.z],
        [p.position.x, p.position.y, p.position.z],
      );
      if (hit) {
        p.live = false;
        this.onImpact(hit, {
          ...p.event,
          targetId: hit.id,
          location: hit.location,
          position: hit.point,
          projectile: true,
        });
        if (p.recoverable) {
          // Keep the pickup on the incoming side of walls and terrain.
          this.direction.copy(p.velocity).normalize().multiplyScalar(-0.02);
          this.onRecover(
            [
              hit.point[0] + this.direction.x,
              hit.point[1] + this.direction.y,
              hit.point[2] + this.direction.z,
            ],
            p.event.weaponId,
            [p.velocity.x, p.velocity.y, p.velocity.z],
          );
        }
      }
    }
  }
  render(alpha: number): void {
    let index = 0;
    for (const p of this.projectiles) {
      if (!p.live) continue;
      this.dummy.position.lerpVectors(p.previous, p.position, alpha);
      this.direction.copy(p.velocity).normalize();
      this.dummy.quaternion.setFromUnitVectors(this.up, this.direction);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(index++, this.dummy.matrix);
    }
    this.mesh.count = index;
    this.mesh.visible = index > 0;
    if (index) this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear(): void {
    for (const p of this.projectiles) p.live = false;
    this.mesh.count = 0;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
