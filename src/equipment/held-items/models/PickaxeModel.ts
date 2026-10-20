import * as THREE from "three/webgpu";
import type { HeldItemGeometry } from "../HeldItemGeometry";
import type { HeldItemMaterials } from "../HeldItemMaterials";
import type { HeldItemModel } from "../HeldItemTypes";

export function createPickaxeModel(g: HeldItemGeometry, m: HeldItemMaterials): HeldItemModel {
  const group = new THREE.Group();
  group.name = "pickaxe";

  g.cylinder(group, 0.027, 0.036, 0.78, m.wood, [0, -0.08, 0]);
  g.cylinder(group, 0.041, 0.039, 0.072, m.woodDark, [0, -0.43, 0]);
  for (let i = 0; i < 4; i++) {
    g.cylinder(group, 0.038, 0.038, 0.019, m.leather, [0, -0.28 + i * 0.046, 0]);
  }
  // Jedna, mocno wyprofilowana głowica z końcami wygiętymi w dół.
  g.polygon(group, [
    [-0.36, 0.27], [-0.24, 0.37], [-0.085, 0.395],
    [0, 0.37], [0.085, 0.395], [0.24, 0.37],
    [0.36, 0.27], [0.235, 0.31], [0.08, 0.332],
    [0, 0.316], [-0.08, 0.332], [-0.235, 0.31],
  ], 0.065, m.iron);
  g.polygon(group, [
    [-0.35, 0.27], [-0.24, 0.37], [-0.215, 0.365], [-0.282, 0.3],
  ], 0.067, m.ironLight, [0, 0, 0], 0.001);
  g.polygon(group, [
    [0.35, 0.27], [0.24, 0.37], [0.215, 0.365], [0.282, 0.3],
  ], 0.067, m.ironLight, [0, 0, 0], 0.001);
  g.box(group, [0.092, 0.145, 0.095], m.ironDark, [0, 0.334, 0]);

  group.rotation.set(0.12, 0, -0.28);
  return { group };
}
