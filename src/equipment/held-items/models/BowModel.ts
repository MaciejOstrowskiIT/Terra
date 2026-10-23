import * as THREE from "three/webgpu";
import { HeldItemGeometry } from "../HeldItemGeometry";
import type { HeldItemMaterials } from "../HeldItemMaterials";
import type { HeldItemFrame, HeldItemModel } from "../HeldItemTypes";

export function createBowModel(
  g: HeldItemGeometry,
  m: HeldItemMaterials,
): HeldItemModel {
  const group = new THREE.Group();
  group.name = "bow";

  const limb = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.52, 0),
    new THREE.Vector3(0, -0.32, -0.12),
    new THREE.Vector3(0, 0, -0.18),
    new THREE.Vector3(0, 0.32, -0.12),
    new THREE.Vector3(0, 0.52, 0),
  ]);
  g.tube(group, limb, 0.022, m.wood, 24);
  g.cylinder(group, 0.028, 0.028, 0.17, m.leather, [0, -0.04, -0.18]);
  for (const y of [-0.48, 0.48]) {
    g.cylinder(group, 0.027, 0.027, 0.08, m.woodDark, [0, y, -0.02]);
  }

  const upper = new THREE.Vector3(0, 0.52, 0);
  const lower = new THREE.Vector3(0, -0.52, 0);
  // Positive Z is towards the archer. The shaft passes beside the grip.
  const center = new THREE.Vector3(0.037, 0.025, 0.08);
  const upperString = g.segment(group, upper, center, 0.0035, m.cord);
  const lowerString = g.segment(group, lower, center, 0.0035, m.cord);
  upperString.name = "bow-string-upper";
  lowerString.name = "bow-string-lower";

  const shaftLength = 0.72;
  // Arrow-local origin is the nock: every part shares the same -Z axis.
  const shaftCenterZ = -shaftLength / 2;

  const arrow = new THREE.Group();
  arrow.name = "nocked-arrow";
  group.add(arrow);
  const shaft = g.cylinder(
    arrow,
    0.007,
    0.007,
    shaftLength,
    m.woodLight,
    [0, 0, shaftCenterZ],
    6,
  );
  shaft.name = "arrow-shaft";
  shaft.rotation.x = Math.PI / 2;
  const tip = g.mesh(
    arrow,
    new THREE.ConeGeometry(0.019, 0.09, 4),
    m.ironLight,
    [0, 0, -shaftLength - 0.03],
  );
  tip.name = "arrow-head";
  tip.rotation.x = -Math.PI / 2;
  for (let i = 0; i < 3; i++) {
    const vane = new THREE.Group();
    vane.position.z = -0.035;
    vane.rotation.z = (i * Math.PI * 2) / 3;
    arrow.add(vane);
    const feather = g.polygon(
      vane,
      [
        [0, 0],
        [0.035, 0.024],
        [0.12, 0.024],
        [0.14, 0],
      ],
      0.002,
      m.leather,
      [0, 0, 0],
      0,
    );
    feather.rotation.y = Math.PI / 2;
  }
  arrow.visible = false;
  group.rotation.set(0, 0, 0);

  function update(frame: HeldItemFrame): void {
    const draw = THREE.MathUtils.clamp(frame.draw, 0, 1);
    center.z = 0.08 + draw * 0.22;
    HeldItemGeometry.placeSegment(upperString, upper, center);
    HeldItemGeometry.placeSegment(lowerString, lower, center);
    arrow.visible = frame.drawing;
    arrow.position.copy(center);
  }
  return { group, update };
}
