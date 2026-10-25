import type { VehicleDefinition } from "../../VehicleRegistry";

export const definition: VehicleDefinition = {
  id: "bicycle",
  name: "Bicycle",
  type: "LAND",
  strategy: "pedals",
  model: "bicycle",
  speed: 17,
  acceleration: 3.5,
  steering: 1.4,
  mass: 18,
  drag: 1.4,
  durability: 250,
  energy: "none",
  collider: { half: [0.3, 0.6, 0.95] },
  seats: [{ role: "driver", position: [0, 0.95, 0] }],
};
