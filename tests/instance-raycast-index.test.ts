import { expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { InstanceRaycastIndex } from "../src/resources/InstanceRaycastIndex";

function fixture() {
  const geometry = new THREE.BoxGeometry(3, 6, 3),
    material = new THREE.MeshBasicMaterial(),
    mesh = new THREE.InstancedMesh(geometry, material, 100),
    pose = new THREE.Object3D();
  for (let i = 0; i < 100; i++) {
    pose.position.set(((i % 10) - 5) * 8, i % 3, (Math.floor(i / 10) - 5) * 8);
    pose.rotation.y = i * 0.13;
    pose.scale.set(1 + (i % 3) * 0.2, 1, 1);
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
  }
  mesh.position.set(128, 2, -256);
  mesh.rotation.y = 0.4;
  mesh.scale.set(1.1, 1, 0.9);
  mesh.updateMatrixWorld(true);
  mesh.computeBoundingSphere();
  return {
    mesh,
    index: new InstanceRaycastIndex(mesh),
    dispose: () => {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
function normalize(hits: THREE.Intersection[]) {
  return hits
    .map((h) => [h.instanceId, Math.round(h.distance * 1e7)])
    .sort((a, b) => a[1]! - b[1]! || a[0]! - b[0]!);
}
it("matches exact Three hits for short rays, transformed chunks, negative cells and long-ray fallback", () => {
  const f = fixture(),
    ray = new THREE.Raycaster(),
    a: THREE.Intersection[] = [],
    b: THREE.Intersection[] = [],
    local = new THREE.Vector3();
  for (let i = 0; i < 180; i++) {
    const id = i % 100;
    local
      .set(((id % 10) - 5) * 8, 1 + (id % 3), (Math.floor(id / 10) - 5) * 8 + 4)
      .applyMatrix4(f.mesh.matrixWorld);
    ray.ray.origin.copy(local);
    ray.ray.direction
      .set(i % 4 === 0 ? 0.6 : 0, 0, -1)
      .transformDirection(f.mesh.matrixWorld);
    ray.far = i % 5 === 0 ? Infinity : 6;
    ray.near = i % 7 === 0 ? 2 : 0;
    a.length = b.length = 0;
    ray.intersectObject(f.mesh, false, a);
    f.index.raycast(ray, b);
    expect(normalize(b)).toEqual(normalize(a));
    expect(b.every((hit) => hit.object === f.mesh)).toBe(true);
  }
  ray.layers.set(2);
  b.length = 0;
  expect(f.index.raycast(ray, b)).toBe(0);
  expect(b).toHaveLength(0);
  f.dispose();
});
it("refits moved and removed instances without stale or duplicate hits", () => {
  const f = fixture(),
    ray = new THREE.Raycaster(
      new THREE.Vector3(128, 2, -254),
      new THREE.Vector3(0, 0, -1),
      0,
      6,
    ),
    hits: THREE.Intersection[] = [];
  f.mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, 0));
  f.index.refit(0);
  // Cold queries retain exact native hits until the incremental index is ready.
  for (let i = 0; i < 4; i++) {
    hits.length = 0;
    f.index.raycast(ray, hits);
  }
  hits.length = 0;
  expect(f.index.raycast(ray, hits)).toBeLessThan(20);
  expect(hits.some((h) => h.instanceId === 0)).toBe(true);
  f.mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
  f.index.refit(0);
  hits.length = 0;
  f.index.raycast(ray, hits);
  expect(hits.some((h) => h.instanceId === 0)).toBe(false);
  f.dispose();
});
