import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { PlacedBuilding } from "../building/BuildingTypes";

/** Pooled world arrows. Local -Z points into the impact, with the shaft behind it. */
export class ArrowPickupRenderer {
  private geometry: THREE.BufferGeometry;
  private material = new THREE.MeshStandardNodeMaterial({
    vertexColors: true,
    roughness: 0.9,
  });
  private mesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private direction = new THREE.Vector3();
  private forward = new THREE.Vector3(0, 0, -1);
  constructor(private parent: THREE.Group) {
    const parts: THREE.BufferGeometry[] = [];
    const add = (geometry: THREE.BufferGeometry, color: string) => {
      const part = geometry.toNonIndexed();
      geometry.dispose();
      const colors = new Float32Array(part.getAttribute("position").count * 3),
        c = new THREE.Color(color);
      for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
      part.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      parts.push(part);
    };
    add(
      new THREE.CylinderGeometry(0.009, 0.009, 0.7, 6)
        .rotateX(Math.PI / 2)
        .translate(0, 0, 0.35),
      "#ab8154",
    );
    add(
      new THREE.ConeGeometry(0.025, 0.09, 4)
        .rotateX(-Math.PI / 2)
        .translate(0, 0, 0.02),
      "#a5b4b3",
    );
    for (let i = 0; i < 3; i++)
      add(
        new THREE.BoxGeometry(0.003, 0.055, 0.13)
          .translate(0, 0.022, 0.59)
          .rotateZ((i * Math.PI * 2) / 3),
        "#d1bb90",
      );
    this.geometry = mergeGeometries(parts)!;
    for (const part of parts) part.dispose();
    this.mesh = this.createMesh(64);
  }
  private createMesh(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(
      this.geometry,
      this.material,
      capacity,
    );
    mesh.name = "world-arrow-pickups";
    mesh.count = 0;
    mesh.visible = false;
    this.parent.add(mesh);
    return mesh;
  }
  rebuild(records: readonly PlacedBuilding[]): void {
    let count = 0;
    for (const p of records) if (p.arrowPickup) count++;
    if (count > this.mesh.instanceMatrix.count) {
      const old = this.mesh;
      this.mesh = this.createMesh(2 ** Math.ceil(Math.log2(count)));
      old.removeFromParent();
      old.dispose();
    }
    let index = 0;
    for (const p of records) {
      if (!p.arrowPickup) continue;
      this.dummy.position.set(...p.position);
      this.direction.set(...p.arrowPickup.direction).normalize();
      this.dummy.quaternion.setFromUnitVectors(this.forward, this.direction);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(index++, this.dummy.matrix);
    }
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.computeBoundingSphere();
    }
  }
  prepareWarm(): () => void {
    const count = this.mesh.count,
      visible = this.mesh.visible;
    if (!count)
      this.mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
    this.mesh.count = Math.max(1, count);
    this.mesh.visible = true;
    return () => {
      this.mesh.count = count;
      this.mesh.visible = visible;
    };
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
