import * as THREE from "three/webgpu";
import { createVehicleModelBuilder } from "../../VehicleModelBuilder";
import type { VehicleModelAnimation } from "../../VehicleModels";

/** Low-poly helicopter oriented forward along local -Z, like other vehicles. */
export function createModel(): THREE.BufferGeometry {
  return buildBody(true);
}

function buildBody(includeRotors: boolean): THREE.BufferGeometry {
  const { add, box, beam, finish } = createVehicleModelBuilder();
  const body = "#557c63";
  const dark = "#263b35";
  const glass = "#486f80";
  const metal = "#aebbb6";

  // Cabin, canopy, engine housing, and tail boom.
  box([1.7, 1.15, 2.5], [0, 0.05, -0.35], body);
  box([1.55, 0.74, 0.78], [0, 0.24, -1.35], glass);
  box([1.5, 0.38, 1.2], [0, 0.76, 0.1], dark);
  box([0.26, 0.3, 3.0], [0, 0.2, 2.0], body);
  box([0.14, 0.8, 0.7], [0, 0.53, 3.15], body);
  box([0.62, 0.1, 0.26], [0, 0.12, 3.48], dark);

  // Landing skids.
  for (const side of [-1, 1]) {
    const x = side * 0.77;
    beam([x, -0.45, -0.75], [x, -1.08, -0.75], 0.045, metal);
    beam([x, -0.45, 0.65], [x, -1.08, 0.65], 0.045, metal);
    beam([x, -1.08, -1.25], [x, -1.08, 1.3], 0.065, dark);
  }

  // Mast and hubs belong to the body; blades rotate around separate pivots.
  beam([0, 0.93, -0.1], [0, 1.35, -0.1], 0.1, metal);
  box([0.35, 0.14, 0.35], [0, 1.37, -0.1], dark);
  if (includeRotors) {
    box([6.1, 0.055, 0.24], [0, 1.42, -0.1], dark);
    box([0.24, 0.055, 6.1], [0, 1.42, -0.1], dark);
  }

  if (includeRotors) {
    box([0.07, 0.78, 0.13], [0.2, 0.37, 3.3], metal);
    box([0.07, 0.13, 0.78], [0.2, 0.37, 3.3], metal);
  }
  add(new THREE.CylinderGeometry(0.1, 0.1, 0.11, 8), [0.2, 0.37, 3.3], dark, [
    0,
    0,
    Math.PI / 2,
  ]);
  return finish();
}

export const animation: VehicleModelAnimation = {
  body: () => buildBody(false),
  parts: [
    {
      id: "main-rotor",
      position: [0, 1.42, -0.1],
      axis: "y",
      radiansPerSecond: 32,
      geometry: () => {
        const { box, finish } = createVehicleModelBuilder();
        box([6.1, 0.055, 0.24], [0, 0, 0], "#263b35");
        box([0.24, 0.055, 6.1], [0, 0, 0], "#263b35");
        return finish();
      },
    },
    {
      id: "tail-rotor",
      position: [0.2, 0.37, 3.3],
      axis: "x",
      radiansPerSecond: 48,
      geometry: () => {
        const { box, finish } = createVehicleModelBuilder();
        box([0.07, 0.78, 0.13], [0, 0, 0], "#aebbb6");
        box([0.07, 0.13, 0.78], [0, 0, 0], "#aebbb6");
        return finish();
      },
    },
  ],
};
