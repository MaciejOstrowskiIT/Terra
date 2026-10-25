
import * as THREE from "three/webgpu";
import { createVehicleModelBuilder } from "../../VehicleModelBuilder";

type Point = [number, number, number];

export function createModel() {
  const { add, box, beam, finish } = createVehicleModelBuilder();

  const wood = "#936039";
  const woodLight = "#aa7649";
  const woodDark = "#624027";
  const rim = "#c39762";

  // Longitudinal hull sections: z, half-width.
  const sections = [
    [-1.55, 0.09],
    [-1.32, 0.36],
    [-0.95, 0.62],
    [-0.45, 0.76],
    [0.45, 0.76],
    [0.95, 0.62],
    [1.32, 0.36],
    [1.55, 0.09],
  ];

  // Create a two-sided quad from triangles.
  function surface(
    a: Point,
    b: Point,
    c: Point,
    d: Point,
    color: string,
  ) {
    const vertices = [
      ...a, ...b, ...c,
      ...a, ...c, ...d,
      ...c, ...b, ...a,
      ...d, ...c, ...a,
    ];

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(vertices, 3),
    );
    geometry.computeVertexNormals();
    add(geometry, [0, 0, 0], color);
  }

  for (let i = 0; i < sections.length - 1; i++) {
    const [z1, w1] = sections[i];
    const [z2, w2] = sections[i + 1];

    for (const side of [-1, 1]) {
      const outerTop1: Point = [side * w1, 0.31, z1];
      const outerTop2: Point = [side * w2, 0.31, z2];

      const outerBottom1: Point = [
        side * w1 * 0.63, -0.30, z1,
      ];
      const outerBottom2: Point = [
        side * w2 * 0.63, -0.30, z2,
      ];

      const innerTop1: Point = [
        side * (w1 - 0.045), 0.29, z1,
      ];
      const innerTop2: Point = [
        side * (w2 - 0.045), 0.29, z2,
      ];

      const innerBottom1: Point = [
        side * w1 * 0.53, -0.18, z1,
      ];
      const innerBottom2: Point = [
        side * w2 * 0.53, -0.18, z2,
      ];

      // Exterior curved hull
      surface(
        outerTop1,
        outerTop2,
        outerBottom2,
        outerBottom1,
        i % 2 ? wood : woodLight,
      );

      // Interior hull
      surface(
        innerTop2,
        innerTop1,
        innerBottom1,
        innerBottom2,
        woodDark,
      );

      // Thickness along upper edge
      surface(
        outerTop1,
        innerTop1,
        innerTop2,
        outerTop2,
        woodLight,
      );

      // Continuous wooden gunwale
      beam(
        [side * w1, 0.33, z1],
        [side * w2, 0.33, z2],
        0.028,
        rim,
      );
    }

    // Outer bottom
    surface(
      [-w1 * 0.63, -0.30, z1],
      [w1 * 0.63, -0.30, z1],
      [w2 * 0.63, -0.30, z2],
      [-w2 * 0.63, -0.30, z2],
      woodDark,
    );

    // Inner floor
    surface(
      [-w1 * 0.53, -0.18, z1],
      [-w2 * 0.53, -0.18, z2],
      [w2 * 0.53, -0.18, z2],
      [w1 * 0.53, -0.18, z1],
      wood,
    );
  }

  // Floorboards inside the boat
  for (const x of [-0.29, -0.1, 0.1, 0.29]) {
    box(
      [0.17, 0.025, 1.95],
      [x, -0.155, 0],
      x > 0 ? woodLight : wood,
    );
  }

  // Two simple wooden benches
  for (const z of [-0.65, 0.65]) {
    box([1.17, 0.09, 0.31], [0, 0.13, z], woodLight);

    for (const x of [-0.43, 0.43]) {
      box(
        [0.07, 0.29, 0.08],
        [x, -0.045, z],
        woodDark,
      );
    }
  }

  // Bow and stern caps
  for (const z of [-1.52, 1.52]) {
    box(
      [0.23, 0.065, 0.13],
      [0, 0.29, z],
      rim,
    );
  }


  // Symmetrical wooden oars mounted on both gunwales.
  for (const side of [-1, 1]) {
    const pivot: [number, number, number] = [
      side * 0.76,
      0.39,
      -0.1,
    ];

    const handle: [number, number, number] = [
      side * 0.3,
      0.45,
      0.12,
    ];

    const shaftEnd: [number, number, number] = [
      side * 1.85,
      0.24,
      -0.5,
    ];

    // Shaft passes through the oarlock.
    beam(handle, shaftEnd, 0.032, "#b98b58");

    // Blade follows the same diagonal as the shaft.
    const dx = shaftEnd[0] - pivot[0];
    const dz = shaftEnd[2] - pivot[2];
    const angle = Math.atan2(dx, dz);

    const bladeLength = 0.48;
    const length = Math.hypot(dx, dz);
    const nx = dx / length;
    const nz = dz / length;

    box(
      [0.20, 0.035, bladeLength],
      [
        shaftEnd[0] + nx * bladeLength * 0.38,
        shaftEnd[1] - 0.03,
        shaftEnd[2] + nz * bladeLength * 0.38,
      ],
      "#c9a06c",
      [0, angle, 0],
    );

    // Dark wooden oarlock.
    box(
      [0.09, 0.09, 0.13],
      pivot,
      "#54402b",
    );
  }

  return finish();
}
