import * as THREE from "three/webgpu";
import type { HeldItemGeometry } from "../HeldItemGeometry";
import type { HeldItemMaterials } from "../HeldItemMaterials";
import type { HeldItemModel } from "../HeldItemTypes";

export function createSwordModel(g: HeldItemGeometry, m: HeldItemMaterials): HeldItemModel {
  const group = new THREE.Group();
  group.name = "sword";

  g.cylinder(group, 0.028, 0.032, 0.34, m.leather, [0, -0.105, 0], 8);
  for (let i = 0; i < 5; i++) {
    g.cylinder(group, 0.033, 0.033, 0.01, m.brass, [0, -0.23 + i * 0.049, 0]);
  }
  g.mesh(group, new THREE.IcosahedronGeometry(0.055, 0), m.ironDark, [0, -0.31, 0]);
  g.box(group, [0.30, 0.043, 0.07], m.ironDark, [0, 0.085, 0]);
  for (const x of [-0.135, 0.135]) {
    g.mesh(group, new THREE.IcosahedronGeometry(0.033, 0), m.brass, [x, 0.085, 0]);
  }
  g.box(group, [0.074, 0.052, 0.078], m.brass, [0, 0.112, 0]);
  // Profilowane, zwężające się ostrze z widoczną linią grzbietową.
  g.polygon(group, [
    [-0.066, 0.125], [0.066, 0.125], [0.066, 0.65],
    [0.045, 0.74], [0, 0.855], [-0.045, 0.74], [-0.066, 0.65],
  ], 0.045, m.iron);
  g.polygon(group, [
    [-0.012, 0.14], [0.012, 0.14], [0.012, 0.675],
    [0, 0.82], [-0.012, 0.675],
  ], 0.05, m.ironLight, [0, 0, 0], 0.001);

  group.rotation.set(0.12, 0, -0.28);
  return { group };
}
