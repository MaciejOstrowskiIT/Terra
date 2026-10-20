import * as THREE from "three/webgpu";
import type { HeldItemGeometry } from "../HeldItemGeometry";
import type { HeldItemMaterials } from "../HeldItemMaterials";
import type { HeldItemFrame, HeldItemModel } from "../HeldItemTypes";

export function createFishingRodModel(g: HeldItemGeometry, m: HeldItemMaterials): HeldItemModel {
  const group = new THREE.Group();
  group.name = "rod";

  // Dolna sekcja: rękojeść, blank i skuwki.
  g.cylinder(group, 0.025, 0.037, 0.65, m.woodDark, [0, -0.17, 0], 8);
  g.cylinder(group, 0.015, 0.025, 0.80, m.wood, [0, 0.34, 0], 8);
  for (const y of [-0.41, -0.31, -0.22, 0.17, 0.64]) {
    g.cylinder(group, 0.031, 0.031, 0.021, m.brass, [0, y, 0]);
  }
  for (let i = 0; i < 4; i++) {
    g.cylinder(group, 0.039, 0.039, 0.025, m.leather, [0, -0.33 + i * 0.05, 0]);
  }

  // Wędzisko kończy się ruchomą sekcją (ugięcie, bez zmiany API fishingTip).
  const flexible = new THREE.Group();
  flexible.position.y = 0.74;
  group.add(flexible);
  g.cylinder(flexible, 0.0045, 0.015, 0.54, m.woodLight, [0, 0.27, 0], 8);
  const tip = new THREE.Object3D();
  tip.name = "fishing-line-attachment";
  tip.position.set(0, 0.54, 0);
  flexible.add(tip);

  // Przelotki są przytwierdzone do blanku; ostatnia porusza się z końcówką.
  for (const y of [0.22, 0.54]) {
    const eye = g.mesh(group, new THREE.TorusGeometry(0.021, 0.005, 5, 10), m.ironLight, [0, y, 0.033]);
    eye.rotation.x = Math.PI / 2;
  }
  for (const y of [0.16, 0.38, 0.52]) {
    const eye = g.mesh(flexible, new THREE.TorusGeometry(0.015, 0.004, 5, 10), m.ironLight, [0, y, 0.02]);
    eye.rotation.x = Math.PI / 2;
  }

  const reel = new THREE.Group();
  reel.position.set(0.095, -0.12, 0);
  group.add(reel);
  g.cylinder(group, 0.026, 0.026, 0.14, m.ironDark, [0.054, -0.12, 0], 8).rotation.z = Math.PI / 2;
  g.mesh(reel, new THREE.TorusGeometry(0.067, 0.012, 6, 12), m.ironDark);
  g.cylinder(reel, 0.03, 0.03, 0.045, m.brass, [0, 0, 0], 10);
  g.box(reel, [0.12, 0.012, 0.017], m.ironLight, [0.04, 0, 0]);
  g.cylinder(reel, 0.012, 0.012, 0.06, m.woodDark, [0.1, 0.035, 0], 6);

  group.rotation.set(-0.85, 0, -0.14);
  function update(frame: HeldItemFrame): void {
    // Odkształcenie górnej sekcji pod obciążeniem.
    flexible.rotation.x = -frame.fishingCharge * 0.085;
    if (frame.fishingReel) {
      flexible.rotation.x += Math.sin(frame.elapsed * 9) * 0.014;
      reel.rotation.z += frame.dt * 12;
    }
  }
  return { group, tip, update };
}
