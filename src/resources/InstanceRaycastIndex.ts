import * as THREE from "three/webgpu";

/** Conservative local XZ broadphase. Exact triangle hits still use Three.Mesh.raycast. */
export class InstanceRaycastIndex {
  private cells = new Map<string, number[]>();
  private ranges: Int32Array;
  private present: Uint8Array;
  private seen: Uint32Array;
  private queryId = 0;
  private count: number;
  private built = 0;
  private matrix = new THREE.Matrix4();
  private inverse = new THREE.Matrix4();
  private center = new THREE.Vector3();
  private half = new THREE.Vector3();
  private start = new THREE.Vector3();
  private end = new THREE.Vector3();
  private proxy: THREE.Mesh;
  private hits: THREE.Intersection[] = [];
  constructor(
    private mesh: THREE.InstancedMesh,
    private cellSize = 8,
  ) {
    this.proxy = new THREE.Mesh(mesh.geometry, mesh.material);
    this.count = mesh.count;
    this.ranges = new Int32Array(this.count * 4);
    this.present = new Uint8Array(this.count);
    this.seen = new Uint32Array(this.count);
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    mesh.geometry.boundingBox!.getCenter(this.center);
    mesh.geometry.boundingBox!.getSize(this.half).multiplyScalar(0.5);
  }
  refit(id: number): void {
    if (id < 0 || id >= this.count) return;
    const offset = id * 4;
    this.mesh.getMatrixAt(id, this.matrix);
    const active = Math.abs(this.matrix.determinant()) > 1e-12;
    // Affine AABB center/extents, without transforming eight corner vectors.
    const m = this.matrix.elements,
      c = this.center,
      h = this.half,
      x = m[0] * c.x + m[4] * c.y + m[8] * c.z + m[12],
      z = m[2] * c.x + m[6] * c.y + m[10] * c.z + m[14],
      hx =
        Math.abs(m[0]) * h.x +
        Math.abs(m[4]) * h.y +
        Math.abs(m[8]) * h.z +
        1e-5,
      hz =
        Math.abs(m[2]) * h.x +
        Math.abs(m[6]) * h.y +
        Math.abs(m[10]) * h.z +
        1e-5;
    const x0 = Math.floor((x - hx) / this.cellSize),
      x1 = Math.floor((x + hx) / this.cellSize),
      z0 = Math.floor((z - hz) / this.cellSize),
      z1 = Math.floor((z + hz) / this.cellSize);
    if (
      active &&
      this.present[id] &&
      this.ranges[offset] === x0 &&
      this.ranges[offset + 1] === x1 &&
      this.ranges[offset + 2] === z0 &&
      this.ranges[offset + 3] === z1
    )
      return;
    if (this.present[id]) {
      for (let z = this.ranges[offset + 2]; z <= this.ranges[offset + 3]; z++)
        for (let x = this.ranges[offset]; x <= this.ranges[offset + 1]; x++) {
          const key = `${x},${z}`,
            cell = this.cells.get(key)!;
          const at = cell.indexOf(id);
          if (at >= 0) cell.splice(at, 1);
          if (!cell.length) this.cells.delete(key);
        }
      this.present[id] = 0;
    }
    if (!active) return;
    this.ranges[offset] = x0;
    this.ranges[offset + 1] = x1;
    this.ranges[offset + 2] = z0;
    this.ranges[offset + 3] = z1;
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        const key = `${x},${z}`;
        let cell = this.cells.get(key);
        if (!cell) this.cells.set(key, (cell = []));
        cell.push(id);
      }
    this.present[id] = 1;
  }
  private fallback(
    raycaster: THREE.Raycaster,
    output: THREE.Intersection[],
  ): number {
    this.mesh.raycast(raycaster, output);
    return this.mesh.count;
  }
  raycast(raycaster: THREE.Raycaster, output: THREE.Intersection[]): number {
    if (!raycaster.layers.test(this.mesh.layers)) return 0;
    if (
      !Number.isFinite(raycaster.far) ||
      raycaster.far > 64 ||
      this.mesh.count !== this.count ||
      Math.abs(this.mesh.matrixWorld.determinant()) < 1e-12
    )
      return this.fallback(raycaster, output);
    // Prepare a bounded slice only when the player actually queries this batch.
    // Native raycasting remains exact while the broadphase is incomplete.
    const end = Math.min(this.count, this.built + 32);
    while (this.built < end) this.refit(this.built++);
    if (this.built < this.count) return this.fallback(raycaster, output);
    this.inverse.copy(this.mesh.matrixWorld).invert();
    raycaster.ray
      .at(Math.max(0, raycaster.near), this.start)
      .applyMatrix4(this.inverse);
    raycaster.ray.at(raycaster.far, this.end).applyMatrix4(this.inverse);
    const x0 = Math.floor(Math.min(this.start.x, this.end.x) / this.cellSize),
      x1 = Math.floor(Math.max(this.start.x, this.end.x) / this.cellSize),
      z0 = Math.floor(Math.min(this.start.z, this.end.z) / this.cellSize),
      z1 = Math.floor(Math.max(this.start.z, this.end.z) / this.cellSize);
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > 1024)
      return this.fallback(raycaster, output);
    if (++this.queryId >= 0xffffffff) {
      this.seen.fill(0);
      this.queryId = 1;
    }
    this.proxy.geometry = this.mesh.geometry;
    this.proxy.material = this.mesh.material;
    let tested = 0;
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        const cell = this.cells.get(`${x},${z}`);
        if (!cell) continue;
        for (const id of cell) {
          if (this.seen[id] === this.queryId) continue;
          this.seen[id] = this.queryId;
          tested++;
          this.mesh.getMatrixAt(id, this.matrix);
          this.proxy.matrixWorld.multiplyMatrices(
            this.mesh.matrixWorld,
            this.matrix,
          );
          this.hits.length = 0;
          this.proxy.raycast(raycaster, this.hits);
          for (const hit of this.hits) {
            hit.instanceId = id;
            hit.object = this.mesh;
            output.push(hit);
          }
        }
      }
    this.hits.length = 0;
    return tested;
  }
}
