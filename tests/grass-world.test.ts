import { describe, expect, it } from "vitest";
import { ContinentalBiomes } from "../src/world/ContinentalBiomes";
import type { MacroTerrain } from "../src/world/MacroTerrain";
import type {
  RegionalHydrology,
  WaterSample,
} from "../src/world/RegionalHydrology";
import { defaultConfig, type ChunkData } from "../src/world/types";
import {
  terrainGrassMask,
  extractGrassTile,
  generateGrassTile,
  type GrassTileInput,
} from "../src/world/GrassTileData";
import { generationMetadata } from "../src/world/GenerationMetadata";
function biome(
  temperature: number,
  moisture: number,
  height: number,
  shore = 1000,
  slope = 0,
) {
  const base = {
    config: defaultConfig,
    climate: () => ({ temperature, moisture }),
  } as unknown as MacroTerrain;
  const water = {
    height,
    level: 0,
    shore,
    river: shore < 100,
    wetland: 0,
  } as WaterSample;
  const hydro = { sample: () => water } as unknown as RegionalHydrology;
  return new ContinentalBiomes(base, hydro).sample(
    50,
    80,
    height,
    slope,
    water,
  );
}
describe("continuous grass habitat", () => {
  it("allows green lowland and excludes desert, snow mountains and beaches", () => {
    expect(biome(0.65, 0.5, 25).grass).toBeGreaterThan(0.8);
    for (const b of [
      biome(0.9, 0.1, 25),
      biome(0.65, 0.5, 175),
      biome(0.3, 0.5, 220),
      biome(0.65, 0.5, 3),
      biome(0.65, 0.5, -1),
    ]) {
      expect([
        "Desert",
        "Mountains",
        "Snowy mountains",
        "Beaches",
        "Ocean",
      ]).toContain(b.name);
      expect(b.grass).toBe(0);
    }
    const snow = biome(0.65, 0.5, 175).color;
    expect(snow[0]).toBeGreaterThan(0.7);
  });
  it("gradually thins at dry, mountain and shore transitions rather than using labels as a hard switch", () => {
    const values = Array.from(
      { length: 201 },
      (_, i) => biome(0.8, 0.3 + i * 0.00125, 25).grass!,
    );
    expect(values[0]).toBe(0);
    expect(values.at(-1)).toBeGreaterThan(0.9);
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeGreaterThanOrEqual(values[i - 1] - 1e-8);
      expect(Math.abs(values[i] - values[i - 1])).toBeLessThan(0.1);
    }
    const shore = Array.from(
      { length: 81 },
      (_, i) => biome(0.65, 0.5, 25, 2 + i * 0.2).grass!,
    );
    expect(shore[0]).toBe(0);
    expect(shore.at(-1)).toBe(1);
    for (let i = 1; i < shore.length; i++)
      expect(Math.abs(shore[i] - shore[i - 1])).toBeLessThan(0.04);
  });
});
function terrain(): ChunkData {
  const positions = new Float32Array([
    0, 2, 0, 16, 10, 0, 0, 6, 16, 16, 14, 16,
  ]);
  return {
    gridResolution: 1,
    positions,
    normals: new Float32Array(12),
    colors: new Float32Array(12).fill(0.2),
    indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
    grassCoverage: new Float32Array(4).fill(1),
    details: [],
  };
}
function input(data = terrain()): GrassTileInput {
  const patch = extractGrassTile(
    data,
    16,
    0,
    0,
    0,
    0,
    terrainGrassMask(data, 1),
  )!;
  return {
    ...patch,
    id: 1,
    epoch: 0,
    key: "0,0",
    seed: "grass",
    version: 2,
    x: 0,
    z: 0,
  };
}
describe("grass worker and real surface geometry", () => {
  it("generates repeatable bounded matrices on the exact sloping terrain", () => {
    const a = generateGrassTile(input()),
      b = generateGrassTile(input());
    expect(a.matrices).toEqual(b.matrices);
    expect(a.colors).toEqual(b.colors);
    expect(a.matrices.length / 16).toBe(4096);
    for (let i = 0; i < a.matrices.length; i += 16) {
      const x = a.matrices[i + 12],
        y = a.matrices[i + 13],
        z = a.matrices[i + 14];
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(16);
      expect(z).toBeGreaterThanOrEqual(0);
      expect(z).toBeLessThan(16);
      expect(y).toBeCloseTo(2 + x * 0.5 + z * 0.25 - 0.035, 4);
    }
    expect(
      generateGrassTile({ ...input(), seed: "different" }).matrices,
    ).not.toEqual(a.matrices);
  });
  it("excludes underwater/desert/rock masks and does not put grass over cave openings", () => {
    const d = terrain();
    d.grassCoverage!.fill(0);
    expect(generateGrassTile(input(d)).matrices).toHaveLength(0);
    d.grassCoverage!.fill(1);
    d.indices = new Uint32Array([0, 2, 1]);
    expect(terrainGrassMask(d, 1)[0]).toBe(1);
    const data = generateGrassTile(input(d));
    expect(data.matrices.length).toBeGreaterThan(0);
    for (let i = 0; i < data.matrices.length; i += 16)
      expect(data.matrices[i + 12] + data.matrices[i + 14]).toBeLessThanOrEqual(
        16,
      );
    d.indices = new Uint32Array();
    expect(generateGrassTile(input(d)).matrices).toHaveLength(0);
  });
  it("reads shared chunk-edge vertices without changing the source buffers", () => {
    const d = terrain(),
      before = d.positions.slice();
    const mask = terrainGrassMask(d, 1);
    expect(mask[0]).toBe(3);
    input(d);
    expect(d.positions).toEqual(before);
    expect(extractGrassTile(d, 16, 0, 0, 0, 0, mask)!.grid).toHaveLength(20);
  });
  it("keeps visual grass preferences outside saved generator metadata", () => {
    const a = generationMetadata(defaultConfig),
      b = generationMetadata({
        ...defaultConfig,
        grassDensity: 0,
        grassDistance: 96,
        grassEnabled: false,
      });
    expect(a).toEqual(b);
  });
});
