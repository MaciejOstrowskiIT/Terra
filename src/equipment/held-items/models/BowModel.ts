import * as THREE from "three/webgpu";
import { HeldItemGeometry } from "../HeldItemGeometry";
import type { HeldItemMaterials } from "../HeldItemMaterials";
import type { HeldItemFrame, HeldItemModel } from "../HeldItemTypes";

export function createBowModel(g: HeldItemGeometry, m: HeldItemMaterials): HeldItemModel {
  const group = new THREE.Group();
  group.name = "bow";

  const limb = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.01, -0.52, 0),
    new THREE.Vector3(-0.135, -0.32, -0.075),
    new THREE.Vector3(-0.25, 0, -0.105),
    new THREE.Vector3(-0.135, 0.32, -0.075),
    new THREE.Vector3(0.01, 0.52, 0),
  ]);
  g.tube(group, limb, 0.022, m.wood, 24);
  g.cylinder(group, 0.04, 0.04, 0.17, m.leather, [-0.25, 0, -0.105]);
  for (const y of [-0.48, 0.48]) {
    g.cylinder(group, 0.027, 0.027, 0.08, m.woodDark, [0.005, y, 0]);
  }

  // Cięciwa składa się z dwóch segmentów połączonych w punkcie naciągnięcia.
  const upper = new THREE.Vector3(0.01, 0.52, 0);
  const lower = new THREE.Vector3(0.01, -0.52, 0);
  const center = new THREE.Vector3(0.01, 0, 0);
  const upperString = g.segment(group, upper, center, 0.0035, m.cord);
  const lowerString = g.segment(group, lower, center, 0.0035, m.cord);

  const arrow = new THREE.Group();
  group.add(arrow);
  const shaft = g.cylinder(arrow, 0.007, 0.007, 0.72, m.woodLight, [0, 0, -0.13], 6);
  shaft.rotation.x = Math.PI / 2;
  const tip = g.mesh(arrow, new THREE.ConeGeometry(0.029, 0.095, 4), m.ironLight, [0, 0, -0.54]);
  tip.rotation.x = -Math.PI / 2;
  for (const x of [-0.023, 0.023]) {
    g.polygon(arrow, [[0, -0.055], [0.09, 0], [0, 0.055]], 0.007, m.leather, [x, 0, 0.14], 0);
  }
  arrow.visible = false;
  group.rotation.set(0.12, 0, -0.28);

  function update(frame: HeldItemFrame): void {
    center.z = frame.draw * 0.22;
    HeldItemGeometry.placeSegment(upperString, upper, center);
    HeldItemGeometry.placeSegment(lowerString, lower, center);
    arrow.visible = frame.drawing;
    arrow.position.z = frame.draw * 0.22;
  }
  return { group, update };
}
