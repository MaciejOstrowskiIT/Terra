import { afterEach, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { VegetationBatchPool } from "../src/world/VegetationBatchPool";
import { DetailResources, TerrainChunk } from "../src/world/TerrainChunk";
import type { ChunkData, Detail } from "../src/world/types";

const cleanup: { dispose(): void }[] = [];
afterEach(() => {
  for (const item of cleanup.reverse()) item.dispose();
  cleanup.length = 0;
});
function poolFixture(max = 4) {
  const geometry = new THREE.BoxGeometry(),
    material = new THREE.MeshStandardNodeMaterial(),
    pool = new VegetationBatchPool(max, max);
  cleanup.push(geometry, material, pool);
  return { geometry, material, pool };
}
it("reuses UUID and exact GPU attributes, resets transient state and bounds", () => {
  const { geometry, material, pool } = poolFixture(),
    a = pool.acquire(geometry, material, 4),
    matrix = a.instanceMatrix,
    color = a.instanceColor!,
    uuid = a.uuid;
  a.layers.set(31);
  a.position.set(100, 200, 300);
  a.updateMatrix();
  a.setMatrixAt(0, new THREE.Matrix4().makeTranslation(1000, 0, 0));
  a.computeBoundingSphere();
  pool.release(a);
  const b = pool.acquire(geometry, material, 1);
  expect(b).toBe(a);
  expect(b.uuid).toBe(uuid);
  expect(b.instanceMatrix).toBe(matrix);
  expect(b.instanceColor).toBe(color);
  expect(b.count).toBe(1);
  expect(b.layers.mask).toBe(1);
  expect(b.position.length()).toBe(0);
  expect(b.boundingSphere).toBeNull();
  expect(b.matrixAutoUpdate).toBe(false);
  expect(b.instanceMatrix.count).toBe(1024);
  expect(pool.stats.reused).toBe(1);
  pool.release(b);
  pool.release(b);
  expect(pool.stats.idle).toBe(1);
});
it("bounds idle memory, disposes evicted slots and never disposes shared models", () => {
  const { geometry, material, pool } = poolFixture(1),
    dispose = vi.spyOn(geometry, "dispose"),
    a = pool.acquire(geometry, material, 1),
    b = pool.acquire(geometry, material, 1),
    destroy = vi.spyOn(b, "dispose");
  pool.release(a);
  pool.release(b);
  expect(pool.stats.idle).toBe(1);
  expect(pool.stats.evicted).toBe(1);
  expect(destroy).toHaveBeenCalledTimes(1);
  expect(dispose).not.toHaveBeenCalled();
  pool.dispose();
  expect(pool.stats.bytes).toBe(0);
});
it("enforces the idle byte budget independently of slot count", () => {
  const geometry = new THREE.BoxGeometry(),
    material = new THREE.MeshBasicNodeMaterial(),
    pool = new VegetationBatchPool(100, 100, 1024);
  cleanup.push(geometry, material, pool);
  const mesh = pool.acquire(geometry, material, 1),
    dispose = vi.spyOn(mesh, "dispose");
  pool.release(mesh);
  expect(pool.stats.idle).toBe(0);
  expect(pool.stats.idleBytes).toBe(0);
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(pool.stats.bytes).toBe(0);
});
it("restores food visibility and stable food IDs after chunk reload", () => {
  const resources = new DetailResources(),
    material = new THREE.MeshStandardNodeMaterial();
  cleanup.push(resources, material);
  const food: Detail = { ...detail(undefined, 0), kind: "berries" },
    create = (removed: boolean) =>
      new TerrainChunk(
        data([food]),
        1,
        1,
        128,
        material,
        resources,
        "test",
        () => false,
        () => removed,
        2,
      );
  const a = create(true),
    id = [...a.foodInstances.keys()][0],
    mesh = a.group.children.find(
      (c) => (c as THREE.InstancedMesh).isInstancedMesh,
    ) as THREE.InstancedMesh;
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(0, matrix);
  expect(matrix.elements[0]).toBe(0);
  a.dispose();
  const b = create(false);
  cleanup.push(b);
  expect([...b.foodInstances.keys()]).toEqual([id]);
  expect(b.group.children).toContain(mesh);
  mesh.getMatrixAt(0, matrix);
  expect(matrix.elements[0]).not.toBe(0);
});
function data(details: Detail[]): ChunkData {
  return {
    positions: new Float32Array([0, 0, 0, 128, 0, 0, 0, 0, 128, 128, 0, 128]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    colors: new Float32Array(12).fill(0.5),
    indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
    details,
    gridResolution: 1,
  };
}
function detail(species: Detail["species"], i: number): Detail {
  return {
    kind: "tree",
    species,
    x: 10 + i * 12,
    y: 0,
    z: 10,
    scale: 1,
    rotation: 0.2,
    tint: 0.3,
    spawnIndex: i,
  };
}
it("merges identical trunk/crown geometry while preserving every color, transform and resource ID", () => {
  const resources = new DetailResources(),
    material = new THREE.MeshStandardNodeMaterial();
  cleanup.push(resources, material);
  const details = [
      detail("oak", 0),
      detail("autumn", 1),
      detail("birch", 2),
      detail("pine", 3),
    ],
    chunk = new TerrainChunk(
      data(details),
      0,
      0,
      128,
      material,
      resources,
      "test",
      () => false,
      () => false,
      2,
    );
  cleanup.push(chunk);
  // Four old trunk batches become one; oak and autumn share one crown model.
  expect(chunk.resourceMeshes).toHaveLength(4);
  expect(chunk.resourceInstances.size).toBe(4);
  const trunks = chunk.resourceMeshes.filter(
    (m) => m.geometry === resources.vegetation.trees.oak.trunk.geometry,
  );
  expect(trunks).toHaveLength(1);
  expect(trunks[0].count).toBe(4);
  const color = new THREE.Color(),
    matrix = new THREE.Matrix4();
  for (const mesh of chunk.resourceMeshes)
    for (let i = 0; i < mesh.count; i++) {
      const resource = chunk.resolveInstance(mesh, i)!;
      expect(resource).toBeDefined();
      const d = resource.detail,
        model = resources.vegetation.trees[d.species!],
        isTrunk = mesh === trunks[0];
      mesh.getColorAt(i, color);
      const expected = (isTrunk ? model.trunk : model.leaves).color
        .clone()
        .multiplyScalar(0.85 + d.tint * 0.3);
      expect(
        Math.hypot(
          color.r - expected.r,
          color.g - expected.g,
          color.b - expected.b,
        ),
      ).toBeLessThan(0.000001);
      mesh.getMatrixAt(i, matrix);
      expect(matrix.elements[12]).toBeCloseTo(d.x);
      expect(matrix.elements[14]).toBeCloseTo(d.z);
    }
  const first = [...chunk.resourceInstances.keys()][0];
  expect(chunk.hideResource(first)).toBe(true);
  for (const mesh of chunk.resourceMeshes)
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      if (matrix.elements[0] === 0)
        expect(chunk.resolveInstance(mesh, i)).toBeUndefined();
    }
});
it("reloads pooled meshes without stale resource ownership or hidden/removed instances", () => {
  const resources = new DetailResources(),
    material = new THREE.MeshStandardNodeMaterial();
  cleanup.push(resources, material);
  const a = new TerrainChunk(
      data([detail("oak", 0)]),
      0,
      0,
      128,
      material,
      resources,
      "test",
      () => false,
      () => false,
      2,
    ),
    meshes = [...a.resourceMeshes],
    ids = [...a.resourceInstances.keys()];
  a.hideResource(ids[0]);
  a.dispose();
  const b = new TerrainChunk(
    data([detail("oak", 0)]),
    5,
    2,
    128,
    material,
    resources,
    "test",
    () => false,
    () => false,
    2,
  );
  cleanup.push(b);
  expect(resources.batches.stats.reused).toBe(2);
  for (const mesh of b.resourceMeshes) {
    expect(meshes).toContain(mesh);
    const resource = b.resolveInstance(mesh, 0)!;
    expect(resource.id).not.toBe(ids[0]);
    expect(resource.chunkX).toBe(5);
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(0, m);
    expect(m.elements[0]).not.toBe(0);
    expect(a.resolveInstance(mesh, 0)).toBeUndefined();
  }
});
