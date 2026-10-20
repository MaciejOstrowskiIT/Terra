import * as THREE from "three/webgpu";
import { uv, smoothstep, float, uniform } from "three/tsl";
import { hashSeed } from "../utils/SeededRandom";
import type { WeatherSample } from "./WeatherState";
export class CloudSystem {
  private opacity = uniform(0.3);
  private driftX = 0;
  private driftZ = 0;
  private lastTime = 0;
  private geometry = new THREE.PlaneGeometry(1, 1);
  private material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private mesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  constructor(scene: THREE.Scene) {
    const radial = uv().sub(0.5).length();
    this.material.opacityNode = float(1)
      .sub(smoothstep(0.25, 0.5, radial))
      .mul(this.opacity);
    this.material.fog = false;
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, 1024);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 0;
    scene.add(this.mesh);
  }
  update(
    sample: WeatherSample,
    time: number,
    camera: THREE.Camera,
    count: number,
    hour: number,
    enabled: boolean,
  ): void {
    this.mesh.visible = enabled;
    this.mesh.count = enabled ? count : 0;
    const elevation = Math.sin(((hour - 6) / 24) * Math.PI * 2),
      day = THREE.MathUtils.smoothstep(elevation, -0.12, 0.55),
      warm =
        (1 - THREE.MathUtils.smoothstep(Math.abs(elevation), 0.05, 0.35)) *
        THREE.MathUtils.smoothstep(elevation, -0.12, 0.04),
      storm = sample.precipitation * 0.5;
    this.material.color.setRGB(
      (0.025 + day * 0.9 + warm * 0.18) * (1 - storm),
      (0.035 + day * 0.92 + warm * 0.05) * (1 - storm),
      Math.max(0.015, 0.055 + day * 0.92 - warm * 0.05) * (1 - storm),
    );
    this.opacity.value = 0.1 + sample.cloud * 0.65;
    const dt = Math.max(0, Math.min(0.25, time - this.lastTime));
    this.lastTime = time;
    this.driftX += sample.windX * dt * 0.6;
    this.driftZ += sample.windZ * dt * 0.6;
    for (let i = 0; i < count; i++) {
      const h = hashSeed(`cloud:${i}`),
        x = (h % 1000) / 1000,
        z = ((h >>> 10) % 1000) / 1000;
      this.dummy.position.set(
        camera.position.x +
          ((((x * 3600 + this.driftX) % 3600) + 3600) % 3600) -
          1800,
        Math.max(230, camera.position.y + 140) + (i % 3) * 35,
        camera.position.z +
          ((((z * 3600 + this.driftZ) % 3600) + 3600) % 3600) -
          1800,
      );
      this.dummy.rotation.set(-Math.PI / 2, 0, (h % 628) / 100);
      this.dummy.scale.set(
        300 + sample.cloud * 500,
        200 + sample.cloud * 430,
        1,
      );
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (count) this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
