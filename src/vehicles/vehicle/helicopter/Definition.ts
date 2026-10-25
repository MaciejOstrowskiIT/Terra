import type { VehicleDefinition } from "../../VehicleRegistry";

export const definition: VehicleDefinition = {
  id: "helicopter",
  name: "Light Helicopter",
  type: "AIR",
  strategy: "helicopter-flight",
  model: "helicopter",
  speed: 18,
  acceleration: 4.5,
  steering: 1.35,
  mass: 950,
  drag: 1.65,
  durability: 900,
  energy: "none",
  collider: { half: [1.0, 0.9, 2.1] },
  seats: [
    { role: "driver", position: [-0.42, 0.25, -0.3] },
    { role: "passenger", position: [0.42, 0.25, -0.3] },
  ],
};
