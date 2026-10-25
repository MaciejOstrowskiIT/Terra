import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { vehicleRegistry } from "../src/vehicles/VehicleRegistry";
import { vehicleGeometry } from "../src/vehicles/VehicleModels";
import { registerVehicleStrategy } from "../src/vehicles/VehicleController";
import { getVehicleStrategy } from "../src/vehicles/VehicleStrategyRegistry";
import { strategy as boatStrategy } from "../src/vehicles/vehicle/wooden-boat/Strategy";
import {
  strategy as bicycleStrategy,
  prepareGround,
} from "../src/vehicles/vehicle/bicycle/Strategy";

it("registers extracted strategies and preserves the original two-argument API", () => {
  expect(getVehicleStrategy("paddles")?.step).toBe(boatStrategy);
  expect(getVehicleStrategy("pedals")?.step).toBe(bicycleStrategy);
  expect(getVehicleStrategy("pedals")?.prepare).toBe(prepareGround);
  const step = () => {};
  registerVehicleStrategy("architecture:legacy", step);
  expect(getVehicleStrategy("architecture:legacy")?.step).toBe(step);
  expect(getVehicleStrategy("architecture:legacy")?.prepare).toBeUndefined();
  expect(() => registerVehicleStrategy("architecture:legacy", step)).toThrow(
    "Duplicate vehicle strategy",
  );
});

it("preserves built-in definitions and exact model buffers across extraction", () => {
  const fingerprints = ["wooden-boat", "bicycle"].map((id) => {
    const definition = vehicleRegistry.get(id)!;
    const geometry = vehicleGeometry(definition.model);
    const hash = createHash("sha256");
    hash.update(JSON.stringify(definition));
    for (const name of Object.keys(geometry.attributes).sort()) {
      const attribute = geometry.getAttribute(name);
      hash.update(name);
      hash.update(
        new Uint8Array(
          attribute.array.buffer,
          attribute.array.byteOffset,
          attribute.array.byteLength,
        ),
      );
    }
    if (geometry.index)
      hash.update(new Uint8Array(geometry.index.array.buffer));
    geometry.dispose();
    return [definition.id, hash.digest("hex")];
  });
  expect(fingerprints).toMatchInlineSnapshot(`
    [
      [
        "wooden-boat",
        "39b5c2cfcd47dd8d2c3855548ee1b2e8d5f4546832188aacfd1ca58746291708",
      ],
      [
        "bicycle",
        "1a44154bc3ba6a2534e592ca26109d27f9af13fc5e2766b7ab7cba31755375c5",
      ],
    ]
  `);
});
