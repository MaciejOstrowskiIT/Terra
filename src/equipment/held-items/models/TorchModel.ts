import * as THREE from "three/webgpu";
import type { HeldItemGeometry } from "../HeldItemGeometry";
import type { HeldItemMaterials } from "../HeldItemMaterials";
import type { HeldItemFrame, HeldItemModel } from "../HeldItemTypes";

export function createTorchModel(g: HeldItemGeometry, m: HeldItemMaterials): HeldItemModel {
  const group = new THREE.Group();
  group.name = "torch";

  g.cylinder(group, 0.029, 0.035, 0.73, m.wood, [0, -0.075, 0]);
  for (let i = 0; i < 4; i++) {
    g.cylinder(group, 0.038, 0.038, 0.022, m.leather, [0, -0.29 + i * 0.051, 0]);
  }
  g.cylinder(group, 0.074, 0.05, 0.19, m.woodDark, [0, 0.315, 0]);
  for (const y of [0.235, 0.35]) {
    g.cylinder(group, 0.078, 0.078, 0.024, m.ironDark, [0, y, 0]);
  }

  const flames = new THREE.Group();
  flames.position.y = 0.45;
  group.add(flames);
  const outer = g.mesh(flames, new THREE.IcosahedronGeometry(0.1, 0), m.flame);
  outer.scale.set(0.9, 1.9, 0.82);
  const inner = g.mesh(flames, new THREE.IcosahedronGeometry(0.066, 0), m.flameCore, [0, -0.014, 0.015]);
  inner.scale.set(0.8, 1.6, 0.8);

  group.rotation.set(0.12, 0, -0.28);
  function update(frame: HeldItemFrame): void {
    const t = frame.elapsed;
    outer.scale.y = 1.9 * (1 + Math.sin(t * 11) * 0.1);
    inner.scale.y = 1.6 * (1 + Math.sin(t * 15 + 0.5) * 0.13);
    flames.rotation.z = Math.sin(t * 4.3) * 0.095;
  }
  return { group, update };
}
