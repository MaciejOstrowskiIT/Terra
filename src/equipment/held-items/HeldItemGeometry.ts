import * as THREE from "three/webgpu";

export type Point3 = readonly [number, number, number];
export type Point2 = readonly [number, number];

const UP = new THREE.Vector3(0, 1, 0);
const SEGMENT = new THREE.Vector3();

/** Pomocnicze budowanie siatek i centralne zarządzanie geometrią. */
export class HeldItemGeometry {
  private readonly geometries = new Set<THREE.BufferGeometry>();

  mesh(
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    position: Point3 = [0, 0, 0],
  ): THREE.Mesh {
    this.geometries.add(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.renderOrder = 10000;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  }

  cylinder(
    parent: THREE.Object3D,
    top: number,
    bottom: number,
    height: number,
    material: THREE.Material,
    position: Point3 = [0, 0, 0],
    sides = 8,
  ): THREE.Mesh {
    return this.mesh(
      parent,
      new THREE.CylinderGeometry(top, bottom, height, sides),
      material,
      position,
    );
  }

  box(
    parent: THREE.Object3D,
    dimensions: Point3,
    material: THREE.Material,
    position: Point3 = [0, 0, 0],
  ): THREE.Mesh {
    return this.mesh(parent, new THREE.BoxGeometry(...dimensions), material, position);
  }

  /** Geometryczna sylwetka ostrza/głowicy z niewielką fazą na krawędzi. */
  polygon(
    parent: THREE.Object3D,
    outline: readonly Point2[],
    depth: number,
    material: THREE.Material,
    position: Point3 = [0, 0, 0],
    bevel = 0.005,
  ): THREE.Mesh {
    if (outline.length < 3) throw new Error("Polygon requires at least three points");
    const shape = new THREE.Shape();
    shape.moveTo(outline[0][0], outline[0][1]);
    for (let i = 1; i < outline.length; i++) {
      shape.lineTo(outline[i][0], outline[i][1]);
    }
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth,
      steps: 1,
      bevelEnabled: bevel > 0,
      bevelSegments: 1,
      bevelSize: bevel,
      bevelThickness: bevel,
      curveSegments: 2,
    });
    geometry.translate(0, 0, -depth / 2);
    return this.mesh(parent, geometry, material, position);
  }

  tube(
    parent: THREE.Object3D,
    curve: THREE.Curve<THREE.Vector3>,
    radius: number,
    material: THREE.Material,
    segments = 16,
  ): THREE.Mesh {
    return this.mesh(
      parent,
      new THREE.TubeGeometry(curve, segments, radius, 6, false),
      material,
    );
  }

  /** Jednostkowy cylinder pomiędzy dwoma punktami; nadaje się też do animowania. */
  segment(
    parent: THREE.Object3D,
    start: THREE.Vector3,
    end: THREE.Vector3,
    radius: number,
    material: THREE.Material,
  ): THREE.Mesh {
    const mesh = this.cylinder(parent, radius, radius, 1, material, [0, 0, 0], 6);
    HeldItemGeometry.placeSegment(mesh, start, end);
    return mesh;
  }

  static placeSegment(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3): void {
    SEGMENT.subVectors(end, start);
    const length = SEGMENT.length();
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.scale.y = length;
    if (length > 0.00001) mesh.quaternion.setFromUnitVectors(UP, SEGMENT.multiplyScalar(1 / length));
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    this.geometries.clear();
  }
}
