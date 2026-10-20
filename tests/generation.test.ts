import { describe, expect, it } from "vitest";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { defaultConfig as worldDefaults } from "../src/world/types";
import { hashSeed, seededRandom } from "../src/utils/SeededRandom";
const defaultConfig = { ...worldDefaults, generatorVersion: 1 as const };

describe("seeded world generation", () => {
  it("normalizes numeric and string seeds and reproduces PRNG sequences", () => {
    expect(hashSeed(42)).toBe(hashSeed("42"));
    const a = seededRandom("test"),
      b = seededRandom("test");
    for (let i = 0; i < 100; i++) expect(a()).toBe(b());
  });
  it("reproduces complete meshes and vegetation, independent of request order", () => {
    const config = { ...defaultConfig, resolution: 12 };
    const a = new TerrainGenerator(config),
      b = new TerrainGenerator(config);
    const chunk = a.generateChunk(-2, 1);
    b.generateChunk(20, -4);
    expect(b.generateChunk(-2, 1)).toEqual(chunk);
  });
  it("produces visibly different terrain for different seeds", () => {
    const a = new TerrainGenerator(defaultConfig),
      b = new TerrainGenerator({ ...defaultConfig, seed: "other-world" });
    let difference = 0;
    for (let x = -800; x <= 800; x += 80)
      difference += Math.abs(a.height(x, x / 2) - b.height(x, x / 2));
    expect(difference / 21).toBeGreaterThan(15);
  });
  it.each([64, 128, 256])(
    "matches heights, normals, colors on all borders, including negative coordinates (size %s)",
    (chunkSize) => {
      const n = 8,
        terrain = new TerrainGenerator({
          ...defaultConfig,
          chunkSize,
          resolution: n,
        });
      const a = terrain.generateChunk(-1, -1),
        right = terrain.generateChunk(0, -1),
        down = terrain.generateChunk(-1, 0);
      for (let i = 0; i <= n; i++) {
        const east = (i * (n + 1) + n) * 3,
          west = i * (n + 1) * 3;
        const south = (n * (n + 1) + i) * 3,
          north = i * 3;
        expect(a.positions[east + 1]).toBe(right.positions[west + 1]);
        expect(a.positions[south + 1]).toBe(down.positions[north + 1]);
        for (const attr of ["normals", "colors"] as const) {
          expect(a[attr].slice(east, east + 3)).toEqual(
            right[attr].slice(west, west + 3),
          );
          expect(a[attr].slice(south, south + 3)).toEqual(
            down[attr].slice(north, north + 3),
          );
        }
      }
    },
  );
  it("keeps mesh values finite and normals unit length", () => {
    const chunk = new TerrainGenerator({
      ...defaultConfig,
      resolution: 8,
    }).generateChunk(100, -200);
    expect(
      [...chunk.positions, ...chunk.normals, ...chunk.colors].every(
        Number.isFinite,
      ),
    ).toBe(true);
    for (let i = 0; i < chunk.normals.length; i += 3)
      expect(Math.hypot(...chunk.normals.slice(i, i + 3))).toBeCloseTo(1, 5);
    expect(Math.max(...chunk.indices)).toBeLessThan(chunk.positions.length / 3);
  });
  it("places trees only above water on suitable slopes and reflects density", () => {
    const terrain = new TerrainGenerator({ ...defaultConfig, resolution: 4 });
    let trees = 0;
    for (let z = -3; z <= 3; z++)
      for (let x = -3; x <= 3; x++) {
        const chunk = terrain.generateChunk(x, z);
        for (const d of chunk.details.filter((d) => d.kind === "tree")) {
          trees++;
          const surface = terrain.surface(x * 128 + d.x, z * 128 + d.z);
          expect(surface.height).toBeGreaterThan(defaultConfig.seaLevel + 3);
          expect(surface.slope).toBeLessThan(0.55);
          expect(d.y).toBeCloseTo(surface.height - 0.15, 6);
        }
      }
    expect(trees).toBeGreaterThan(0);
    expect(
      new TerrainGenerator({
        ...defaultConfig,
        resolution: 4,
        vegetationDensity: 0,
      })
        .generateChunk(0, 0)
        .details.filter(
          (d) => !["berries", "mushrooms", "edible-plant"].includes(d.kind),
        ),
    ).toEqual([]);
  });
  it("contains coastlines, mountains and varied biomes over a broad region", () => {
    const t = new TerrainGenerator(defaultConfig),
      biomes = new Set<string>();
    let min = Infinity,
      max = -Infinity;
    for (let z = -6000; z <= 6000; z += 180)
      for (let x = -6000; x <= 6000; x += 180) {
        const s = t.surface(x, z);
        min = Math.min(min, s.height);
        max = Math.max(max, s.height);
        biomes.add(t.biomes.sample(x, z, s.height, s.slope).name);
      }
    expect(min).toBeLessThan(0);
    expect(max).toBeGreaterThan(150);
    expect([...biomes]).toEqual(
      expect.arrayContaining([
        "Ocean",
        "Beaches",
        "Forest",
        "Grasslands",
        "Mountains",
        "Snowy mountains",
        "Desert",
      ]),
    );
  });
});
