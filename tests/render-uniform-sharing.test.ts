import { describe, expect, it } from "vitest";
import { Scene, Vector3 } from "three/webgpu";
import { objectGroup, renderGroup } from "three/tsl";
import { DetailResources } from "../src/world/TerrainChunk";
import { DistantVegetation } from "../src/world/DistantVegetation";
import { defaultConfig } from "../src/world/types";
import { waterSky } from "../src/world/WaterSurfaceDetail";
import { weatherUniforms } from "../src/weather/WeatherUniforms";

interface Uniform {
  getGroup(): unknown;
  value: unknown;
}
describe("world-wide render uniforms", () => {
  it("shares fade settings while preserving updates without recompiling materials", () => {
    const resources = new DetailResources();
    try {
      const nodes = resources as unknown as {
        fadeStart: Uniform;
        fadeEnd: Uniform;
      };
      resources.updateFade(512, true);
      const version = resources.vegetation.material.version;
      resources.updateFade(1024, true);
      expect(nodes.fadeStart.getGroup()).toBe(renderGroup);
      expect(nodes.fadeEnd.getGroup()).toBe(renderGroup);
      expect(nodes.fadeStart.value).toBe(934);
      expect(nodes.fadeEnd.value).toBe(1024);
      expect(resources.vegetation.material.version).toBe(version);
    } finally {
      resources.dispose();
    }
  });
  it("shares forest and water-sky values without sharing weather object buffers", () => {
    const forest = new DistantVegetation(new Scene(), { ...defaultConfig });
    try {
      const nodes = forest as unknown as Record<string, Uniform>;
      for (const key of ["clock", "density", "reach", "nearEnd"])
        expect(nodes[key].getGroup()).toBe(renderGroup);
      const version = forest.material.version;
      forest.update(new Vector3(100, 30, 200), 1000, false);
      expect(nodes.clock.value).toBe(1);
      expect(forest.material.version).toBe(version);
      expect(waterSky.horizon.getGroup()).toBe(renderGroup);
      expect(waterSky.zenith.getGroup()).toBe(renderGroup);
      // Keep the async compilation-sensitive weather graph on the existing path.
      for (const node of Object.values(weatherUniforms))
        expect(node.getGroup()).toBe(objectGroup);
    } finally {
      forest.dispose();
    }
  });
});
