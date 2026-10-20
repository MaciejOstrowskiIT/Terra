import * as THREE from "three/webgpu";
import type { HeldItemGeometry } from "../HeldItemGeometry";
import type { HeldItemMaterials } from "../HeldItemMaterials";
import type { HeldItemModel } from "../HeldItemTypes";

export function createAxeModel(g: HeldItemGeometry, m: HeldItemMaterials): HeldItemModel {
  const group = new THREE.Group();
  group.name = "axe";

  // Trzonek z ciemnym zakończeniem i skórzanymi owijkami.
  g.cylinder(group, 0.029, 0.037, 0.79, m.wood, [0, -0.075, 0]);
  g.cylinder(group, 0.038, 0.043, 0.075, m.woodDark, [0, -0.43, 0]);
  for (let i = 0; i < 5; i++) {
    g.cylinder(group, 0.038, 0.038, 0.016, m.leather, [0, -0.3 + i * 0.038, 0]);
  }

  // Ostrze: nieregularny obrys zamiast walca + boxa.
  g.polygon(group, [
    [-0.038, 0.24], [0.065, 0.37], [0.255, 0.43],
    [0.306, 0.41], [0.282, 0.285], [0.314, 0.165],
    [0.258, 0.15], [0.06, 0.205],
  ], 0.066, m.iron);
  g.polygon(group, [
    [0.264, 0.425], [0.306, 0.41], [0.282, 0.285],
    [0.314, 0.165], [0.264, 0.154], [0.24, 0.285],
  ], 0.068, m.ironLight, [0, 0, 0], 0.002);
  g.box(group, [0.09, 0.15, 0.1], m.ironDark, [0.013, 0.289, 0]);
  g.cylinder(group, 0.044, 0.044, 0.016, m.brass, [0, 0.19, 0]);

  group.rotation.set(0.12, 0, -0.28);
  return { group };
}
