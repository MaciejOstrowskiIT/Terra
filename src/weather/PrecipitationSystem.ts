import * as THREE from "three/webgpu";
import { hashSeed } from "../utils/SeededRandom";
import type { WeatherSample } from "./WeatherState";
import type { BuildingService } from "../building/BuildingService";
import type { PlacedBuilding } from "../building/BuildingTypes";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import { roofHeightForPieces } from "./WeatherExposure";
export const precipitationCapacity = 2000;
export function particleBudget(
  qualityBudget: number,
  s: WeatherSample,
): number {
  return Math.min(
    precipitationCapacity,
    Math.max(0, Math.floor(qualityBudget * s.precipitation)),
  );
}
export class PrecipitationSystem {
  private geometry = new THREE.CylinderGeometry(0.009, 0.009, 1, 3);
  private material = new THREE.MeshBasicNodeMaterial({
    color: "#a6c8d0",
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  private mesh: THREE.InstancedMesh;
  private splashGeometry = new THREE.RingGeometry(0.08, 0.15, 6);
  private splashMaterial = new THREE.MeshBasicNodeMaterial({
    color: "#b9d2d1",
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private splashes: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private direction = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private cycle = new Int32Array(precipitationCapacity).fill(-2147483648);
  private offsets = new Float32Array(precipitationCapacity * 3);
  private cache = new Map<
    string,
    { floor: number; roof: number; at: number; revision: number }
  >();
  private lastTime = 0;
  private driftX = 0;
  private driftZ = 0;
  private fallDistance = 0;
  private splashX = new Float32Array(48);
  private splashY = new Float32Array(48);
  private splashZ = new Float32Array(48);
  private splashUntil = new Float64Array(48);
  private cursor = 0;
  private roofs: PlacedBuilding[] = [];
  private roofRevision = -1;
  private roofX = Infinity;
  private roofZ = Infinity;
  constructor(
    scene: THREE.Scene,
    private physics: PhysicsWorld,
    private buildings: BuildingService,
    private terrain: () => TerrainGenerator,
  ) {
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, 4096);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.splashes = new THREE.InstancedMesh(
      this.splashGeometry,
      this.splashMaterial,
      1024,
    );
    this.splashes.count = 0;
    this.splashes.frustumCulled = false;
    scene.add(this.mesh, this.splashes);
  }
  reset(seed: string): void {
    this.lastTime = 0;
    this.driftX = 0;
    this.driftZ = 0;
    this.fallDistance = 0;
    this.roofRevision = -1;
    this.roofs = [];
    for (let i = 0; i < precipitationCapacity; i++) {
      const h = hashSeed(`${seed}:drop:${i}`);
      this.offsets[i * 3] = (h % 4096) / 4096;
      this.offsets[i * 3 + 1] = ((h >>> 12) % 4096) / 4096;
      this.offsets[i * 3 + 2] = ((h >>> 22) % 1024) / 1024;
    }
    this.cycle.fill(-2147483648);
    this.cache.clear();
    this.splashUntil.fill(0);
  }
  get diagnostics(): {
    particles: number;
    splashes: number;
    cachedGround: number;
  } {
    return {
      particles: this.mesh.count,
      splashes: this.splashes.count,
      cachedGround: this.cache.size,
    };
  }
  private ground(
    x: number,
    z: number,
    time: number,
  ): { floor: number; roof: number } {
    const gx = Math.floor(x / 3),
      gz = Math.floor(z / 3),
      key = `${gx},${gz}`,
      old = this.cache.get(key);
    if (old && time - old.at < 2 && old.revision === this.buildings.revision)
      return old;
    const terrain = this.terrain(),
      wx = (gx + 0.5) * 3,
      wz = (gz + 0.5) * 3,
      h = terrain.height(wx, wz),
      hit = this.physics.ground(wx, wz, h + 30),
      floor = Math.max(
        hit ? h + 30 - hit.timeOfImpact : h,
        terrain.waterLevel(wx, wz),
      ),
      value = {
        floor,
        roof: -10000,
        at: time,
        revision: this.buildings.revision,
      };
    this.cache.set(key, value);
    if (this.cache.size > 512)
      this.cache.delete(this.cache.keys().next().value!);
    return value;
  }
  update(
    s: WeatherSample,
    time: number,
    camera: THREE.Camera,
    budget: number,
    enabled: boolean,
  ): void {
    const dt = Math.max(0, Math.min(0.25, time - this.lastTime));
    this.lastTime = time;
    this.driftX += s.windX * dt * 0.22;
    this.driftZ += s.windZ * dt * 0.22;
    const underwater =
        camera.position.y <
        this.terrain().waterLevel(camera.position.x, camera.position.z) - 0.1,
      count = enabled && !underwater ? particleBudget(budget, s) : 0,
      snow = s.snow,
      fall = 22 * (1 - snow) + 2.4 * snow,
      height = 32;
    if (
      count &&
      (this.roofRevision !== this.buildings.revision ||
        Math.hypot(
          camera.position.x - this.roofX,
          camera.position.z - this.roofZ,
        ) > 3)
    ) {
      this.roofRevision = this.buildings.revision;
      this.roofX = camera.position.x;
      this.roofZ = camera.position.z;
      this.roofs = this.buildings
        .nearby(this.roofX, this.roofZ, 32)
        .filter(
          (p) =>
            ["roof", "floor"].includes(p.type) &&
            Math.abs(p.position[0] - this.roofX) < 25 &&
            Math.abs(p.position[2] - this.roofZ) < 25 &&
            this.buildings.isSupported(p.id),
        );
    }
    this.fallDistance += fall * dt;
    this.material.color.setRGB(
      0.38 + snow * 0.37,
      0.58 + snow * 0.23,
      0.63 + snow * 0.15,
    );
    this.material.opacity = 0.45 + snow * 0.3;
    let visible = 0;
    for (let i = 0; i < count; i++) {
      const j = i * 3,
        progress = this.fallDistance + this.offsets[j + 1] * height,
        cycle = Math.floor(progress / height),
        x =
          camera.position.x +
          ((((this.offsets[j] * 40 + this.driftX) % 40) + 40) % 40) -
          20,
        z =
          camera.position.z +
          ((((this.offsets[j + 2] * 40 + this.driftZ) % 40) + 40) % 40) -
          20,
        y = camera.position.y + 18 - (progress % height),
        g = this.ground(x, z, time),
        floor = Math.max(g.floor, roofHeightForPieces(this.roofs, x, z));
      if (y <= floor + 0.12) {
        if (
          this.cycle[i] !== cycle &&
          this.cycle[i] !== -2147483648 &&
          snow < 0.5
        ) {
          const at = this.cursor++ % 48;
          this.splashX[at] = x;
          this.splashY[at] = floor + 0.03;
          this.splashZ[at] = z;
          this.splashUntil[at] = time + 0.22;
        }
        this.cycle[i] = cycle;
        continue;
      }
      if (this.cycle[i] === -2147483648) this.cycle[i] = cycle - 1;
      this.dummy.position.set(x, y, z);
      this.direction.set(s.windX * 0.22, -fall, s.windZ * 0.22).normalize();
      this.dummy.quaternion.setFromUnitVectors(this.up, this.direction);
      this.dummy.scale.set(1 + snow * 4, 0.85 - snow * 0.76, 1 + snow * 4);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(visible++, this.dummy.matrix);
    }
    this.mesh.count = visible;
    this.mesh.visible = visible > 0;
    if (visible) this.mesh.instanceMatrix.needsUpdate = true;
    let splashes = 0;
    if (enabled && !underwater)
      for (let i = 0; i < 48; i++)
        if (this.splashUntil[i] > time) {
          this.dummy.position.set(
            this.splashX[i],
            this.splashY[i],
            this.splashZ[i],
          );
          this.dummy.rotation.set(-Math.PI / 2, 0, 0);
          this.dummy.scale.setScalar(
            0.5 + (1 - (this.splashUntil[i] - time) / 0.22),
          );
          this.dummy.updateMatrix();
          this.splashes.setMatrixAt(splashes++, this.dummy.matrix);
        }
    this.splashes.count = splashes;
    if (splashes) this.splashes.instanceMatrix.needsUpdate = true;
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ): Promise<void> {
    this.mesh.count = 1;
    this.splashes.count = 1;
    try {
      await renderer.compileAsync(this.mesh, camera, scene);
      await renderer.compileAsync(this.splashes, camera, scene);
    } finally {
      this.mesh.count = 0;
      this.splashes.count = 0;
    }
  }
  dispose(): void {
    for (const mesh of [this.mesh, this.splashes]) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.geometry.dispose();
    this.material.dispose();
    this.splashGeometry.dispose();
    this.splashMaterial.dispose();
    this.cache.clear();
  }
}
