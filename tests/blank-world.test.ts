import { describe, expect, it } from "vitest";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { defaultConfig } from "../src/world/types";
import { generateDistantTerrain } from "../src/world/DistantTerrainData";
import { animalSpawns } from "../src/wildlife/AnimalSpawning";
import { generateCaveNetwork } from "../src/underground/CaveNetworkGenerator";
import { WeatherSimulation } from "../src/weather/WeatherSimulation";
describe("reserved blank UI sandbox seed", () => {
  it.each([1, 2] as const)(
    "uses flat matching heightfields at all LODs for generator %s",
    (version) => {
      const g = new TerrainGenerator({
        ...defaultConfig,
        seed: "blank",
        generatorVersion: version,
        caveVersion: 1,
      });
      for (const [x, z] of [
        [0, 0],
        [-4000, 2300],
        [8090, -8123],
      ]) {
        expect(g.height(x, z)).toBe(8);
        expect(g.surface(x, z)).toEqual({
          height: 8,
          slope: 0,
          normal: [0, 1, 0],
        });
      }
      for (const segments of [16, 64]) {
        const chunk = g.generateChunk(-1, 2, true, segments);
        expect(chunk.details).toHaveLength(0);
        expect(chunk.waterPositions).toBeUndefined();
        for (let i = 1; i < chunk.positions.length; i += 3) {
          expect(chunk.positions[i]).toBe(8);
          expect(chunk.normals[i]).toBe(1);
        }
      }
      expect(generateDistantTerrain(g, -2, 1).forest?.clusters).toBe(0);
      expect(animalSpawns(g, 0, 0, 100)).toHaveLength(0);
      expect(generateCaveNetwork(g, 0, 0)).toBeNull();
    },
  );
  it("keeps an empty world dry after introduction, reload and long simulation", () => {
    const weather = new WeatherSimulation();
    weather.restore(null, "blank", 2);
    weather.advance(5000);
    const saved = weather.snapshot();
    weather.restore(saved, "blank", 2);
    expect(weather.sample(500, -1000).condition).toBe("Clear");
    expect(weather.sample(500, -1000).precipitation).toBe(0);
  });
  it("leaves other seeds on their actual terrain generator", () => {
    const g = new TerrainGenerator({
      ...defaultConfig,
      seed: "blank-other",
      generatorVersion: 2,
    });
    expect(g.height(0, 0)).not.toBe(g.height(1000, 1000));
  });
});
