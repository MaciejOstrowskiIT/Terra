import * as THREE from "three/webgpu";
import type { HeldItemGeometry } from "../HeldItemGeometry";
import type { HeldItemMaterials } from "../HeldItemMaterials";
import type { HeldItemModel } from "../HeldItemTypes";

export function createSpearModel(g: HeldItemGeometry, m: HeldItemMaterials): HeldItemModel {
  const group = new THREE.Group();
  group.name = "spear";

  g.cylinder(group, 0.019, 0.034, 1.43, m.wood, [0, 0.13, 0]);
  g.cylinder(group, 0.038, 0.038, 0.065, m.ironDark, [0, 0.84, 0]);
  for (let i = 0; i < 4; i++) {
    g.cylinder(group, 0.034, 0.034, 0.017, m.leather, [0, -0.33 + i * 0.065, 0]);
  }
  g.polygon(group, [
    [0, 1.175], [0.077, 0.948], [0.06, 0.862],
    [0, 0.843], [-0.06, 0.862], [-0.077, 0.948],
  ], 0.05, m.iron);
  g.polygon(group, [
    [0, 1.158], [0.019, 0.97], [0, 0.87], [-0.019, 0.97],
  ], 0.055, m.ironLight, [0, 0, 0], 0.001);
  group.rotation.set(0.12, 0, -0.28);
  return { group };
}
