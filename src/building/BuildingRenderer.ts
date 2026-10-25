import * as THREE from "three/webgpu";
import { BuildingGeometry } from "./BuildingGeometry";
import { buildingRegistry, type BuildingType } from "./BuildingRegistry";
import type { PlacedBuilding, BuildingPlacement } from "./BuildingTypes";
import { worldPoint } from "./BuildingSnapping";
import { ArrowPickupRenderer } from "../combat/ArrowPickupRenderer";
interface Batch {
  mesh: THREE.InstancedMesh;
  ids: string[];
}
interface DoorAnimation {
  progress: number;
  target: number;
  index: number;
  record: PlacedBuilding;
}
interface Collapse {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardNodeMaterial;
  start: number;
  position: THREE.Vector3;
  yaw: number;
}
export class BuildingRenderer {
  externalFireLighting = false;
  readonly group = new THREE.Group();
  readonly assets = new BuildingGeometry();
  readonly batches = new Map<BuildingType, Batch>();
  readonly ghost: THREE.Mesh;
  private ghostMaterial = new THREE.MeshStandardNodeMaterial({
    color: "#69da99",
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    roughness: 1,
    side: THREE.DoubleSide,
  });
  private dummy = new THREE.Object3D();
  private supportGeometry = new THREE.BoxGeometry(0.22, 1, 0.22);
  private supports!: THREE.InstancedMesh;
  private ghostSupports!: THREE.InstancedMesh;
  private arrows: ArrowPickupRenderer;
  private ghostTarget = new THREE.Vector3();
  private doors = new Map<string, DoorAnimation>();
  private animatedBatches = new Set<THREE.InstancedMesh>();
  private fires: PlacedBuilding[] = [];
  private flameGeometry = new THREE.ConeGeometry(0.25, 0.65, 6);
  private flameMaterial = new THREE.MeshBasicNodeMaterial({
    color: "#ffab49",
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  private flames: THREE.InstancedMesh;
  private lights: THREE.PointLight[] = [];
  private lightElapsed = 1;
  private collapses: Collapse[] = [];
  private collapseCursor = 0;
  constructor(private scene: THREE.Scene) {
    this.arrows = new ArrowPickupRenderer(this.group);
    const color = new THREE.Color("#634c35"),
      positions = this.supportGeometry.getAttribute("position");
    this.supportGeometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(
        Array.from({ length: positions.count }, () => color.toArray()).flat(),
        3,
      ),
    );
    this.supports = new THREE.InstancedMesh(
      this.supportGeometry,
      this.assets.material,
      4096,
    );
    this.ghostSupports = new THREE.InstancedMesh(
      this.supportGeometry,
      this.ghostMaterial,
      4,
    );
    this.supports.count = this.ghostSupports.count = 0;
    this.supports.visible = this.ghostSupports.visible = false;
    this.group.add(this.supports, this.ghostSupports);
    for (const d of buildingRegistry.all()) {
      const mesh = new THREE.InstancedMesh(
        this.assets.get(d.id),
        this.assets.material,
        1024,
      );
      mesh.count = 0;
      mesh.visible = false;
      this.batches.set(d.id, { mesh, ids: [] });
      this.group.add(mesh);
    }
    this.ghost = new THREE.Mesh(
      this.assets.get("foundation"),
      this.ghostMaterial,
    );
    this.ghost.visible = false;
    this.ghost.frustumCulled = false;
    this.ghost.renderOrder = 10;
    this.flames = new THREE.InstancedMesh(
      this.flameGeometry,
      this.flameMaterial,
      1024,
    );
    this.flames.count = 0;
    this.flames.visible = false;
    this.flames.frustumCulled = false;
    this.group.add(this.flames, this.ghost);
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight("#ffb15d", 0, 7, 2);
      this.lights.push(light);
      scene.add(light);
    }
    for (let i = 0; i < 8; i++) {
      const material = new THREE.MeshStandardNodeMaterial({
        vertexColors: true,
        roughness: 1,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.assets.get("foundation"), material);
      mesh.visible = false;
      this.group.add(mesh);
      this.collapses.push({
        mesh,
        material,
        start: -Infinity,
        position: new THREE.Vector3(),
        yaw: 0,
      });
    }
    scene.add(this.group);
  }
  private pose(p: BuildingPlacement, doorProgress = 0): THREE.Matrix4 {
    this.dummy.position.set(...p.position);
    this.dummy.rotation.set(0, p.yaw, 0);
    this.dummy.scale.setScalar(1);
    const hinge = buildingRegistry.get(p.type)?.hinge;
    if (hinge) {
      this.dummy.position.set(...worldPoint(hinge.pivot, p.position, p.yaw));
      this.dummy.rotation.set(
        hinge.axis === "x" ? doorProgress * hinge.angle : 0,
        p.yaw + (hinge.axis === "y" ? doorProgress * hinge.angle : 0),
        0,
        "YXZ",
      );
    } else if (p.type === "door") {
      const hinge = worldPoint([-0.8, 0, 0.04], p.position, p.yaw);
      this.dummy.position.set(...hinge);
      this.dummy.rotation.y += (doorProgress * Math.PI) / 2;
    }
    this.dummy.updateMatrix();
    return this.dummy.matrix;
  }
  rebuild(records: PlacedBuilding[]): void {
    this.updateSupports(this.supports, records);
    this.arrows.rebuild(records);
    const byType = new Map<BuildingType, PlacedBuilding[]>();
    for (const p of records) {
      if (p.arrowPickup) continue;
      const list = byType.get(p.type) ?? [];
      list.push(p);
      byType.set(p.type, list);
    }
    const oldDoors = this.doors;
    this.doors = new Map();
    this.fires = records.filter((p) => p.type === "campfire" && p.lit);
    for (const [type, batch] of this.batches) {
      const list = byType.get(type) ?? [];
      if (list.length > batch.mesh.instanceMatrix.count) {
        const capacity = Math.max(1024, 2 ** Math.ceil(Math.log2(list.length)));
        const previous = batch.mesh;
        batch.mesh = new THREE.InstancedMesh(
          this.assets.get(type),
          this.assets.material,
          capacity,
        );
        this.group.add(batch.mesh);
        previous.removeFromParent();
        previous.dispose();
      }
      batch.ids = list.map((p) => p.id);
      batch.mesh.count = list.length;
      batch.mesh.visible = list.length > 0;
      list.forEach((p, index) => {
        let progress = p.doorOpen ? 1 : 0;
        if (type === "door" || buildingRegistry.get(type)?.hinge) {
          progress = oldDoors.get(p.id)?.progress ?? progress;
          this.doors.set(p.id, {
            progress,
            target: p.doorOpen ? 1 : 0,
            index,
            record: p,
          });
        }
        batch.mesh.setMatrixAt(index, this.pose(p, progress));
      });
      batch.mesh.instanceMatrix.needsUpdate = true;
      if (list.length) {
        batch.mesh.computeBoundingSphere();
        if (
          (type === "door" || buildingRegistry.get(type)?.hinge) &&
          batch.mesh.boundingSphere
        )
          batch.mesh.boundingSphere.radius += 2;
      }
    }
    this.flames.count = Math.min(this.fires.length, 1024);
    this.flames.visible = this.fires.length > 0;
    this.lightElapsed = 1;
  }
  ghostAt(
    p: BuildingPlacement,
    valid: boolean,
    dt: number,
    snapped = false,
  ): void {
    this.updateSupports(this.ghostSupports, [p]);
    const changed = this.ghost.geometry !== this.assets.get(p.type);
    this.ghost.geometry = this.assets.get(p.type);
    const target = this.ghostTarget.set(...p.position);
    if (p.type === "door")
      target.set(...worldPoint([-0.8, 0, 0.04], p.position, p.yaw));
    const hinge = buildingRegistry.get(p.type)?.hinge;
    if (hinge) target.set(...worldPoint(hinge.pivot, p.position, p.yaw));
    if (!this.ghost.visible || changed || snapped)
      this.ghost.position.copy(target);
    else this.ghost.position.lerp(target, 1 - Math.exp(-24 * dt));
    this.ghost.rotation.set(0, p.yaw, 0);
    this.ghostMaterial.color.set(valid ? "#69da99" : "#f27061");
    this.ghost.visible = true;
  }
  hideGhost(): void {
    this.ghost.visible = false;
    this.ghostSupports.visible = false;
  }
  private updateSupports(
    mesh: THREE.InstancedMesh,
    records: readonly BuildingPlacement[],
  ): void {
    const needed = records.reduce(
      (sum, p) =>
        sum +
        ((p.foundationDepth ?? 0.9) > 0.9
          ? buildingRegistry.get(p.type)!.footprint.length
          : 0),
      0,
    );
    if (needed > mesh.instanceMatrix.count && mesh === this.supports) {
      const replacement = new THREE.InstancedMesh(
        this.supportGeometry,
        this.assets.material,
        2 ** Math.ceil(Math.log2(needed)),
      );
      mesh.removeFromParent();
      mesh.dispose();
      this.group.add(replacement);
      this.supports = mesh = replacement;
    }
    let count = 0;
    for (const p of records) {
      const extra = (p.foundationDepth ?? 0.9) - 0.9;
      if (extra <= 0.001) continue;
      const d = buildingRegistry.get(p.type)!;
      if (!d.foundation) continue;
      for (const [x, z] of d.footprint) {
        const at = worldPoint(
          [x * 0.91, -0.88 - extra / 2, z * 0.91],
          p.position,
          p.yaw,
        );
        this.dummy.position.set(...at);
        this.dummy.rotation.set(0, p.yaw, 0);
        this.dummy.scale.set(1, extra + 0.04, 1);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(count++, this.dummy.matrix);
      }
    }
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (count) {
      mesh.computeBoundingBox();
      mesh.computeBoundingSphere();
    }
  }
  collapse(records: PlacedBuilding[], now: number): void {
    for (const p of records) {
      const entry =
        this.collapses[this.collapseCursor++ % this.collapses.length];
      entry.start = now;
      entry.position.set(...p.position);
      entry.yaw = p.yaw;
      if (p.type === "door") {
        entry.position.set(...worldPoint([-0.8, 0, 0.04], p.position, p.yaw));
        entry.yaw += p.doorOpen ? Math.PI / 2 : 0;
      }
      entry.mesh.geometry = this.assets.get(p.type);
      entry.mesh.position.copy(entry.position);
      entry.mesh.rotation.set(0, entry.yaw, 0);
      entry.material.opacity = 0.8;
      entry.mesh.visible = true;
    }
  }
  update(
    now: number,
    dt: number,
    player: THREE.Vector3,
    onDoor: (p: PlacedBuilding, progress: number) => boolean | void,
  ): void {
    const changed = this.animatedBatches;
    changed.clear();
    for (const door of this.doors.values())
      if (Math.abs(door.progress - door.target) > 0.001) {
        if (
          Math.hypot(
            door.record.position[0] - player.x,
            door.record.position[2] - player.z,
          ) > 96
        )
          continue;
        const progress = THREE.MathUtils.clamp(
          door.progress + Math.sign(door.target - door.progress) * dt * 4,
          0,
          1,
        );
        if (onDoor(door.record, progress) === false) continue;
        door.progress = progress;
        const doorBatch = this.batches.get(door.record.type)!;
        doorBatch.mesh.setMatrixAt(
          door.index,
          this.pose(door.record, door.progress),
        );
        doorBatch.mesh.instanceMatrix.addUpdateRange(door.index * 16, 16);
        changed.add(doorBatch.mesh);
      }
    for (const mesh of changed) mesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < this.fires.length; i++) {
      const p = this.fires[i];
      if (Math.hypot(p.position[0] - player.x, p.position[2] - player.z) > 96) {
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.flames.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      this.dummy.position.set(
        p.position[0],
        p.position[1] + 0.48,
        p.position[2],
      );
      this.dummy.rotation.set(
        Math.sin(now * 5 + i) * 0.08,
        now * 0.6 + i,
        Math.cos(now * 4 + i) * 0.06,
      );
      this.dummy.scale.set(
        0.85 + Math.sin(now * 11 + i) * 0.1,
        1 + Math.sin(now * 9 + i) * 0.16,
        0.85,
      );
      this.dummy.updateMatrix();
      if (i < this.flames.instanceMatrix.count)
        this.flames.setMatrixAt(i, this.dummy.matrix);
    }
    if (this.fires.length) this.flames.instanceMatrix.needsUpdate = true;
    this.lightElapsed += dt;
    if (this.lightElapsed > 0.4) {
      this.lightElapsed = 0;
      const nearest = [...this.fires].sort(
        (a, b) =>
          Math.hypot(a.position[0] - player.x, a.position[2] - player.z) -
          Math.hypot(b.position[0] - player.x, b.position[2] - player.z),
      );
      this.lights.forEach((light, i) => {
        const p = nearest[i];
        light.intensity = p ? 8 : 0;
        if (p)
          light.position.set(
            p.position[0],
            p.position[1] + 0.65,
            p.position[2],
          );
      });
    }
    if (this.externalFireLighting)
      for (const light of this.lights) light.intensity = 0;
    for (const entry of this.collapses) {
      if (!entry.mesh.visible) continue;
      const t = (now - entry.start) / 0.8;
      if (t >= 1) {
        entry.mesh.visible = false;
        continue;
      }
      entry.mesh.position.copy(entry.position);
      entry.mesh.position.y -= t * t * 2;
      entry.mesh.rotation.set(t * 0.15, entry.yaw, t * 0.3);
      entry.material.opacity = (1 - t) * 0.8;
    }
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ): Promise<void> {
    const restoreArrows = this.arrows.prepareWarm();
    for (const b of this.batches.values()) {
      b.mesh.visible = true;
      b.mesh.count = 1;
      b.mesh.setMatrixAt(0, new THREE.Matrix4());
    }
    this.ghost.visible = true;
    this.flames.visible = true;
    for (const mesh of [this.supports, this.ghostSupports]) {
      mesh.visible = true;
      mesh.count = 1;
      mesh.setMatrixAt(0, new THREE.Matrix4());
    }
    this.flames.count = 1;
    this.flames.setMatrixAt(0, new THREE.Matrix4());
    this.collapses[0].mesh.visible = true;
    try {
      await renderer.compileAsync(this.group, camera, scene);
    } finally {
      restoreArrows();
      for (const b of this.batches.values()) {
        b.mesh.visible = false;
        b.mesh.count = 0;
      }
      this.ghost.visible = false;
      this.supports.visible = this.ghostSupports.visible = false;
      this.supports.count = this.ghostSupports.count = 0;
      this.flames.visible = false;
      this.flames.count = 0;
      this.collapses[0].mesh.visible = false;
    }
  }
  clear(): void {
    this.rebuild([]);
    this.hideGhost();
    for (const c of this.collapses) c.mesh.visible = false;
    for (const l of this.lights) l.intensity = 0;
  }
  dispose(): void {
    this.supports.dispose();
    this.ghostSupports.dispose();
    this.supportGeometry.dispose();
    this.arrows.dispose();
    this.group.removeFromParent();
    for (const b of this.batches.values()) b.mesh.dispose();
    this.flames.dispose();
    this.flameGeometry.dispose();
    this.flameMaterial.dispose();
    this.ghostMaterial.dispose();
    for (const c of this.collapses) c.material.dispose();
    for (const l of this.lights) l.removeFromParent();
    this.assets.dispose();
  }
}
