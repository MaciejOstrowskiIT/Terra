import { expect, it } from "vitest";
import { serverConfig } from "../server/Config";
import { defaultConfig } from "../src/world/types";
import { generationMetadata } from "../src/world/GenerationMetadata";
it("keeps persisted server metadata unchanged when client graphics defaults evolve", () => {
  const config = serverConfig({ WORLD_SEED: "compat-world" });
  expect(config.world.renderDistance).toBe(8);
  expect(config.world).not.toHaveProperty("simulationDistance");
  expect(config.world).not.toHaveProperty("objectDetail");
  expect(generationMetadata(config.world)).toEqual(
    generationMetadata({
      ...defaultConfig,
      seed: "compat-world",
      waterVersion: 5,
      caveVersion: 0,
    }),
  );
});
