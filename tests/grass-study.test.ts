import { expect, it } from "vitest";
import {
  grassStudySamples,
  GRASS_STUDY,
  meadowColor,
} from "../src/world/GrassStudyData";
import { grassBladeGeometry } from "../src/world/GrassStudyRenderer";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { defaultConfig } from "../src/world/types";

it("keeps the isolated grass seed flat, dry and without generated gameplay details in either world version", () => {
  for (const generatorVersion of [1, 2] as const) {
    const g = new TerrainGenerator({
      ...defaultConfig,
      seed: "blankgrass",
      generatorVersion,
    });
    expect(g.height(-300, 900)).toBe(defaultConfig.seaLevel + 8);
    expect(g.config.caveVersion).toBe(0);
    const chunk = g.generateChunk(0, 0);
    expect(chunk.details).toEqual([]);
    expect(chunk.indices).toHaveLength(6);
    expect(g.generateChunk(1, 0, false, 8).positions[1]).toBe(8);
    expect(g.biomes.sample(0, 0, 8, 0).name).toBe("Grasslands");
  }
});
it("uses repeatable bounded clumps, varied height and a sparse footpath", () => {
  const a = grassStudySamples(),
    b = grassStudySamples();
  expect(a).toEqual(b);
  expect(a.length).toBeGreaterThan(1000);
  expect(a.length).toBeLessThanOrEqual(GRASS_STUDY.capacity);
  for (const p of a) {
    expect(Math.abs(p.x - GRASS_STUDY.x)).toBeLessThanOrEqual(20);
    expect(Math.abs(p.z - GRASS_STUDY.z)).toBeLessThanOrEqual(20);
    expect(
      Math.abs(p.x - (GRASS_STUDY.x + Math.sin(p.z * 0.12) * 3)),
    ).toBeGreaterThanOrEqual(1.1);
  }
  expect(a.some((p) => p.flower)).toBe(true);
});
it("blends the colored ground into the existing sandbox without changing its height", () => {
  expect(meadowColor(-12, -10)).toEqual([0.18, 0.22, 0.18]);
  const c = meadowColor(0, -10);
  expect(c[1]).toBeGreaterThan(c[0]);
  expect(c[1]).toBeGreaterThan(c[2] * 2);
});
it("creates valid indexed blades with bounded triangles and finite normals", () => {
  const geometry = grassBladeGeometry(),
    p = geometry.getAttribute("position"),
    index = geometry.getIndex()!;
  expect(index.count / 3).toBe(35);
  for (const n of geometry.getAttribute("normal").array)
    expect(Number.isFinite(n)).toBe(true);
  for (const i of index.array) expect(i).toBeLessThan(p.count);
  geometry.dispose();
});
