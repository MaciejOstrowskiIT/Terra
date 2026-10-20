import * as THREE from "three/webgpu";
import type { HeldItemGeometry } from "../HeldItemGeometry";
import type { HeldItemMaterials } from "../HeldItemMaterials";
import type { HeldItemModel } from "../HeldItemTypes";

export function createClubModel(g: HeldItemGeometry, m: HeldItemMaterials): HeldItemModel {
  const group = new THREE.Group();
  group.name = "club";

  g.cylinder(group, 0.045, 0.034, 0.65, m.wood, [0, -0.055, 0], 7);
  g.cylinder(group, 0.09, 0.05, 0.38, m.woodLight, [0, 0.235, 0], 7);
  g.mesh(group, new THREE.IcosahedronGeometry(0.092, 0), m.wood, [0, 0.43, 0]);
  for (const y of [0.14, 0.30, 0.38]) {
    g.cylinder(group, 0.084, 0.084, 0.014, m.leather, [0, y, 0], 7);
  }
  for (let i = 0; i < 4; i++) {
    g.cylinder(group, 0.038, 0.038, 0.02, m.leather, [0, -0.33 + i * 0.055, 0]);
  }
  group.rotation.set(0.12, 0, -0.28);
  return { group };
}
