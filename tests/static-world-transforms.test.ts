import { expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { freezeWorldTransforms } from "../src/world/StaticWorldTransforms";
import { VegetationBatchPool } from "../src/world/VegetationBatchPool";
it("keeps anchored world matrices while dynamic siblings still move", () => {
  const scene = new THREE.Scene(),
    root = new THREE.Group(),
    fixed = new THREE.Object3D(),
    actor = new THREE.Object3D();
  root.position.set(128, 0, -256);
  fixed.position.set(4, 3, 2);
  root.add(fixed);
  scene.add(root, actor);
  freezeWorldTransforms(root);
  const expected = fixed.matrixWorld.clone(),
    update = vi.spyOn(fixed, "updateMatrix");
  for (let i = 0; i < 10; i++) {
    actor.position.x = i;
    scene.updateMatrixWorld(true);
    expect(fixed.matrixWorld.equals(expected)).toBe(true);
    expect(actor.matrixWorld.elements[12]).toBe(i);
  }
  expect(update).not.toHaveBeenCalled();
  expect(fixed.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([
    132, 3, -254,
  ]);
});
it("recomputes a pooled mesh world matrix after moving it to another chunk", () => {
  const pool = new VegetationBatchPool(),
    geometry = new THREE.BoxGeometry(),
    material = new THREE.MeshBasicMaterial(),
    a = new THREE.Group(),
    b = new THREE.Group();
  a.position.x = 128;
  b.position.x = -256;
  const mesh = pool.acquire(geometry, material, 1);
  a.add(mesh);
  freezeWorldTransforms(a);
  expect(mesh.matrixWorld.elements[12]).toBe(128);
  pool.release(mesh);
  const reused = pool.acquire(geometry, material, 1);
  b.add(reused);
  freezeWorldTransforms(b);
  expect(reused).toBe(mesh);
  expect(reused.matrixWorld.elements[12]).toBe(-256);
  pool.dispose();
  geometry.dispose();
  material.dispose();
});
