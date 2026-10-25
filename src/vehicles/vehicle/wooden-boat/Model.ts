import { createVehicleModelBuilder } from "../../VehicleModelBuilder";

export function createModel() {
  const { box, beam, finish } = createVehicleModelBuilder();
  for (let i = 0; i < 7; i++)
    box(
      [0.17, 0.12, 2.65],
      [-0.51 + i * 0.17, 0.06, 0],
      i % 2 ? "#8b633b" : "#a47b49",
    );
  for (const side of [-1, 1]) {
    box([0.12, 0.5, 2.5], [side * 0.67, 0.06, 0], "#795332", [
      0,
      0,
      -side * 0.22,
    ]);
    for (const end of [-1, 1])
      box([0.12, 0.48, 0.75], [side * 0.42, 0.08, end * 1.48], "#986a3c", [
        0,
        side * end * 0.65,
        -side * 0.2,
      ]);
    beam([side * 0.6, 0.25, 0.5], [side * 1.15, -0.1, -0.6], 0.035, "#bd975b");
    box([0.17, 0.06, 0.5], [side * 1.1, -0.06, -0.6], "#c09c63", [
      0,
      -side * 0.4,
      0,
    ]);
  }
  for (const z of [-0.7, 0.6]) box([1.22, 0.13, 0.3], [0, 0.3, z], "#bd965d");
  return finish();
}
