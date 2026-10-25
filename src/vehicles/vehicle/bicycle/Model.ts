import * as THREE from "three/webgpu";
import type { Vec3 } from "../../../building/BuildingRegistry";
import { createVehicleModelBuilder } from "../../VehicleModelBuilder";

export function createModel() {
  const { add, box, beam, finish } = createVehicleModelBuilder();
  for (const z of [-0.7, 0.7]) {
    add(new THREE.TorusGeometry(0.35, 0.065, 5, 16), [0, -0.25, z], "#292e2a", [
      0,
      Math.PI / 2,
      0,
    ]);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      beam(
        [0, -0.25, z],
        [0, -0.25 + Math.sin(a) * 0.3, z + Math.cos(a) * 0.3],
        0.012,
        "#9ba8a6",
      );
    }
  }
  const a: Vec3 = [0, -0.25, 0.7],
    b: Vec3 = [0, 0.35, 0.25],
    c: Vec3 = [0, -0.3, 0],
    d: Vec3 = [0, 0.35, -0.55],
    e: Vec3 = [0, -0.25, -0.7];
  for (const [p, q] of [
    [a, b],
    [b, c],
    [c, a],
    [b, d],
    [c, d],
    [d, e],
    [c, e],
  ])
    beam(p, q, 0.035, "#42635a");
  box([0.28, 0.09, 0.35], [0, 0.5, 0.25], "#443629");
  beam([0, 0.35, -0.55], [0, 0.6, -0.6], 0.03, "#b4bab1");
  beam([-0.35, 0.6, -0.6], [0.35, 0.6, -0.6], 0.035, "#383f36");
  box([0.48, 0.05, 0.14], [0, -0.25, 0], "#464b40");
  return finish();
}
