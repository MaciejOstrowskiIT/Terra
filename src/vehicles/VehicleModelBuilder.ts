import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec3 } from "../building/BuildingRegistry";

export function createVehicleModelBuilder() {
  const parts: THREE.BufferGeometry[] = [];
  const add = (
    g: THREE.BufferGeometry,
    at: Vec3,
    paint: string,
    rotation: Vec3 = [0, 0, 0],
  ) => {
    const geometry = g.toNonIndexed();
    g.dispose();
    geometry.deleteAttribute("uv");
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...at),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
      new THREE.Vector3(1, 1, 1),
    );
    geometry.applyMatrix4(matrix);
    const c = new THREE.Color(paint),
      colors = new Float32Array(geometry.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    parts.push(geometry);
  };
  const box = (size: Vec3, at: Vec3, paint: string, rotation?: Vec3) =>
    add(new THREE.BoxGeometry(...size), at, paint, rotation);
  const beam = (a: Vec3, b: Vec3, width: number, paint: string) => {
    const from = new THREE.Vector3(...a),
      to = new THREE.Vector3(...b),
      dir = to.clone().sub(from);
    const g = new THREE.CylinderGeometry(width, width, dir.length(), 6);
    const rotation = new THREE.Euler().setFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        dir.normalize(),
      ),
    );
    add(g, from.add(to).multiplyScalar(0.5).toArray() as Vec3, paint, [
      rotation.x,
      rotation.y,
      rotation.z,
    ]);
  };
  return {
    add,
    box,
    beam,
    finish: () => {
      const merged = mergeGeometries(parts)!;
      for (const p of parts) p.dispose();
      merged.computeBoundingSphere();
      return merged;
    },
  };
}
