import * as THREE from "three/webgpu";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { AnimalAudio } from "../wildlife/AnimalAudio";
import type { PlacedBuilding } from "../building/BuildingTypes";
import type { BuildingWorld } from "../building/BuildingWorld";
import { profileObject } from "../profiling/ProfileTags";
/** Fixed particle budgets; fire illumination shares the existing nearby-light pool. */
export class StationEffects {
  private smokeGeometry = new THREE.IcosahedronGeometry(0.2, 0);
  private sparkGeometry = new THREE.OctahedronGeometry(0.035, 0);
  private hammerGeometry = new THREE.BoxGeometry(0.25, 0.12, 0.14);
  private smokeMaterial = new THREE.MeshBasicNodeMaterial({
    color: "#929384",
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  private sparkMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ffc777" });
  private hammerMaterial = new THREE.MeshStandardNodeMaterial({
    color: "#89928c",
    roughness: 0.7,
  });
  private smoke = profileObject(
    new THREE.InstancedMesh(this.smokeGeometry, this.smokeMaterial, 64),
    "Stations",
    "stations",
    "Station smoke",
  );
  private sparks = profileObject(
    new THREE.InstancedMesh(this.sparkGeometry, this.sparkMaterial, 32),
    "Stations",
    "stations",
    "Forge sparks",
  );
  private hammers = profileObject(
    new THREE.InstancedMesh(this.hammerGeometry, this.hammerMaterial, 8),
    "Stations",
    "stations",
    "Station tools",
  );
  private dummy = new THREE.Object3D();
  private active: PlacedBuilding[] = [];
  private elapsed = 1;
  private sound = -1;
  constructor(
    private store: WorldMutationStore,
    scene: THREE.Scene,
    private audio: AnimalAudio,
    private buildings?: BuildingWorld,
  ) {
    for (const m of [this.smoke, this.sparks, this.hammers]) {
      m.count = 0;
      m.frustumCulled = false;
      scene.add(m);
    }
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ): Promise<void> {
    for (const m of [this.smoke, this.sparks, this.hammers]) {
      m.count = 1;
      m.visible = true;
      m.setMatrixAt(0, new THREE.Matrix4());
      try {
        await renderer.compileAsync(m, camera, scene);
      } finally {
        m.count = 0;
        m.visible = false;
      }
    }
  }
  update(dt: number, time: number, position: THREE.Vector3): void {
    this.elapsed += dt;
    if (this.elapsed > 0.25) {
      this.elapsed = 0;
      this.active = this.store.buildings
        .nearby(position.x, position.z, 40)
        .filter((p) => {
          const v = this.store.stations.view(p.id);
          return v && v.jobs.length > 0 && v.status === "Processing";
        })
        .slice(0, 8);
    }
    let smoke = 0,
      sparks = 0,
      hammers = 0;
    for (let index = 0; index < this.active.length; index++) {
      const p = this.active[index],
        d = this.store.stations.definition(p.id);
      if (!d) continue;
      if (d.fuels.length)
        for (let i = 0; i < 8; i++) {
          const t = (time * 0.28 + i / 8 + index * 0.17) % 1;
          this.dummy.position.set(
            p.position[0] + Math.sin(i * 2.4 + t * 3) * t * 0.5,
            p.position[1] + 2 + t * 3,
            p.position[2] + Math.cos(i * 1.8 + t * 2) * t * 0.5,
          );
          this.dummy.rotation.set(t, i, 0);
          this.dummy.scale.setScalar(0.5 + t * 2);
          this.dummy.updateMatrix();
          this.smoke.setMatrixAt(smoke++, this.dummy.matrix);
        }
      if (d.model === "forge")
        for (let i = 0; i < 4; i++) {
          const t = (time * 1.3 + i * 0.23) % 1;
          this.dummy.position.set(
            p.position[0] + Math.sin(i * 2.4) * t * 0.9,
            p.position[1] + 1 + Math.sin(t * Math.PI) * 0.8,
            p.position[2] + Math.cos(i * 2.4) * t * 0.9,
          );
          this.dummy.scale.setScalar(1 - t);
          this.dummy.updateMatrix();
          this.sparks.setMatrixAt(sparks++, this.dummy.matrix);
        }
      if (
        d.model === "workbench" ||
        d.model === "forge" ||
        d.model === "repair"
      ) {
        this.dummy.position.set(
          p.position[0] + 0.4,
          p.position[1] + 1.3 + Math.max(0, Math.sin(time * 5)) * 0.22,
          p.position[2],
        );
        this.dummy.rotation.set(0, p.yaw, Math.sin(time * 5) * 0.3);
        this.dummy.scale.setScalar(1);
        this.dummy.updateMatrix();
        this.hammers.setMatrixAt(hammers++, this.dummy.matrix);
        if (Math.floor(time / 2) !== this.sound && index === 0) {
          this.sound = Math.floor(time / 2);
          this.audio.playCombat(
            "impact",
            p.position,
            position.toArray() as [number, number, number],
          );
        }
      }
    }
    for (const [mesh, count] of [
      [this.smoke, smoke],
      [this.sparks, sparks],
      [this.hammers, hammers],
    ] as const) {
      mesh.count = count;
      mesh.visible = count > 0;
      if (count) mesh.instanceMatrix.needsUpdate = true;
    }
    const m = this.store.stations.metrics;
    m.particles = smoke + sparks;
    if (this.elapsed === 0 && this.buildings) {
      m.meshes = [...this.buildings.renderer.batches.entries()].filter(
        ([type, b]) =>
          b.mesh.visible &&
          this.store.stations.definition(b.ids[0] ?? "") &&
          type.includes(":"),
      ).length;
      m.colliders = [...this.buildings.physics.active.entries()].reduce(
        (n, [id, list]) =>
          n + (this.store.stations.definition(id) ? list.length : 0),
        0,
      );
    }
  }
  dispose(): void {
    for (const m of [this.smoke, this.sparks, this.hammers]) {
      m.removeFromParent();
      m.dispose();
    }
    for (const g of [
      this.smokeGeometry,
      this.sparkGeometry,
      this.hammerGeometry,
    ])
      g.dispose();
    for (const m of [
      this.smokeMaterial,
      this.sparkMaterial,
      this.hammerMaterial,
    ])
      m.dispose();
    this.active = [];
  }
}
