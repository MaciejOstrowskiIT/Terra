import * as THREE from "three/webgpu";
import type { RiverSpring } from "./RiverSprings";
import { inlandWaterGeometry } from "./SurfaceMaterials";

/** Two batched draws per occupied chunk; materials belong to ChunkManager. */
export class RiverSpringMeshes {
  private geometries: THREE.BufferGeometry[] = [];
  private flow: THREE.Mesh | null = null;
  constructor(
    parent: THREE.Object3D,
    springs: readonly RiverSpring[],
    rockMaterial: THREE.Material,
    waterMaterial?: THREE.Material,
  ) {
    if (!springs.length) return;
    const vertices = springs.reduce((n, s) => n + s.rocks.positions.length, 0),
      faces = springs.reduce((n, s) => n + s.rocks.indices.length, 0);
    const positions = new Float32Array(vertices),
      normals = new Float32Array(vertices),
      colors = new Float32Array(vertices),
      indices = new Uint32Array(faces);
    let v = 0,
      index = 0;
    for (const s of springs) {
      positions.set(s.rocks.positions, v);
      normals.set(s.rocks.normals, v);
      colors.set(s.rocks.colors, v);
      for (const i of s.rocks.indices) indices[index++] = i + v / 3;
      v += s.rocks.positions.length;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.setAttribute("biomeColor", new THREE.BufferAttribute(colors, 3));
    g.setIndex(new THREE.BufferAttribute(indices, 1));
    g.computeBoundingSphere();
    parent.add(new THREE.Mesh(g, rockMaterial));
    this.geometries.push(g);
    if (waterMaterial) {
      const count = springs.reduce((n, s) => n + s.flowPositions.length, 0),
        p = new Float32Array(count),
        a = new Float32Array(count);
      let offset = 0;
      for (const s of springs) {
        p.set(s.flowPositions, offset);
        a.set(s.flowAttributes, offset);
        offset += s.flowPositions.length;
      }
      const water = inlandWaterGeometry(p, a);
      if (water) {
        this.flow = new THREE.Mesh(water, waterMaterial);
        parent.add(this.flow);
        this.geometries.push(water);
      }
    }
  }
  waterVisible(visible: boolean): void {
    if (this.flow) this.flow.visible = visible;
  }
  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.geometries = [];
  }
}
