import type { VehicleDefinition } from "../../VehicleRegistry";

export const definition: VehicleDefinition = {
  id: "wooden-boat",
  name: "Wooden Boat",
  type: "WATER",
  strategy: "paddles",
  model: "boat",
  speed: 14.5,
  acceleration: 5,
  steering: 1.3,
  mass: 100,
  drag: 0.55,
  durability: 450,
  energy: "none",
  collider: { half: [0.7, 0.25, 1.6] },
  seats: [
    { role: "driver", position: [0, 1, 0.6] },
    { role: "passenger", position: [0, 1, -0.7] },
  ],
};
