import { expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import {
  generateDistantForest,
  FOREST_CROWNS,
  type ForestSample,
} from "../src/world/DistantVegetationData";
import { DistantVegetation } from "../src/world/DistantVegetation";
import { ForestQuality } from "../src/world/ForestQuality";
import { forestGeometry } from "../src/world/ForestGeometry";
import { treeHabitat, treeSpecies } from "../src/world/TreeHabitat";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { generateDistantTerrain } from "../src/world/DistantTerrainData";
import { defaultConfig } from "../src/world/types";

function samples(): ForestSample[] {
  return Array.from({ length: 256 }, (_, i) => ({
    x: 32 + (i % 16) * 64,
    z: 32 + Math.floor(i / 16) * 64,
    y: 50,
    slope: 0,
    biome: { name: "Forest", forest: 1, snow: 0, color: [0.1, 0.2, 0.1] },
  }));
}
function generator(version: 1 | 2 = 2) {
  return new TerrainGenerator({ ...defaultConfig, generatorVersion: version });
}
it.each([1, 2] as const)(
  "forest g%i is deterministic, seed-isolated, bounded and never generates full chunks",
  (version) => {
    const g = generator(version),
      full = vi.spyOn(g, "generateChunk"),
      water = vi.spyOn(g, "waterLevel").mockReturnValue(0),
      s = samples();
    const a = generateDistantForest(g, -1, 2, s),
      b = generateDistantForest(g, -1, 2, s);
    expect(a).toEqual(b);
    expect(full).not.toHaveBeenCalled();
    expect(water.mock.calls.length).toBeLessThanOrEqual(2560);
    expect(a.clusters).toBeGreaterThan(100);
    expect(a.clusters).toBeLessThanOrEqual(256);
    expect(a.matrices.length).toBe(a.clusters * FOREST_CROWNS * 16);
    g.config.seed = "different";
    expect(generateDistantForest(g, -1, 2, s).matrices).not.toEqual(a.matrices);
  },
);
it("excludes water, steep slopes and zero density, and shares biome habitat rules", () => {
  const g = generator(),
    s = samples();
  vi.spyOn(g, "waterLevel").mockReturnValue(100);
  expect(generateDistantForest(g, 0, 0, s).clusters).toBe(0);
  vi.spyOn(g, "waterLevel").mockReturnValue(0);
  for (const sample of s) sample.slope = 1;
  expect(generateDistantForest(g, 0, 0, s).clusters).toBe(0);
  g.config.vegetationDensity = 0;
  for (const sample of s) sample.slope = 0;
  expect(generateDistantForest(g, 0, 0, s).clusters).toBe(0);
  expect(
    treeHabitat(2, g.config, { ...s[0].biome, name: "Desert" }, 50, 0, 0, 0.5),
  ).toBe(false);
  expect(treeSpecies({ ...s[0].biome, name: "Autumn Forest" }, 0.4)).toBe(
    "autumn",
  );
});
it("validates individual roots near shoreline and keeps matrix data compact", () => {
  const g = generator();
  vi.spyOn(g, "height").mockReturnValue(50);
  vi.spyOn(g, "waterLevel").mockImplementation((x) => (x > 500 ? 100 : 0));
  const d = generateDistantForest(g, 0, 0, samples());
  for (let i = 0; i < d.anchors.length / 3; i++)
    if (d.anchors[i * 3] > 500)
      expect(
        Array.from(d.matrices.subarray(i * 16, i * 16 + 12)).every(
          (value) => value === 0,
        ),
      ).toBe(true);
  const bytes =
    d.matrices.byteLength +
    d.colors.byteLength +
    d.anchors.byteLength +
    d.parameters.byteLength;
  expect(bytes).toBeLessThanOrEqual(256 * 4 * 100);
});
it("emits finite outward normals and priority-sorted clusters for prefix draw ranges", () => {
  const g = generator();
  vi.spyOn(g, "waterLevel").mockReturnValue(0);
  const d = generateDistantForest(g, 0, 0, samples());
  for (const value of d.matrices) expect(Number.isFinite(value)).toBe(true);
  const geometry = forestGeometry(),
    normals = geometry.getAttribute("normal");
  expect(geometry.getAttribute("position").count).toBe(45);
  for (let i = 0; i < normals.count; i++) {
    expect(
      Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)),
    ).toBeCloseTo(1, 5);
  }
  geometry.dispose();
  let last = -1;
  for (let i = 0; i < d.parameters.length; i += FOREST_CROWNS * 3) {
    expect(d.parameters[i]).toBeGreaterThanOrEqual(last);
    last = d.parameters[i];
  }
});
it("adds forest data while keeping the horizon heightfield and full-generation lifecycle unchanged", () => {
  const g = generator(),
    full = vi.spyOn(g, "generateChunk"),
    a = generateDistantTerrain(g, 0, 0);
  expect(full).not.toHaveBeenCalled();
  expect(a.details).toEqual([]);
  expect(a.positions.length).toBe(33 * 33 * 3);
  expect(a.forest).toBeDefined();
  expect(a.forest!.clusters).toBeLessThanOrEqual(256);
  g.config.vegetationDensity = 0;
  const b = generateDistantTerrain(g, 0, 0);
  expect(b.positions).toEqual(a.positions);
  expect(b.indices).toEqual(a.indices);
  expect(b.forest!.clusters).toBe(0);
});
it("batches all crowns into one opaque mesh with no per-frame transforms/uploads and disposes resources", () => {
  const scene = new THREE.Scene(),
    config = { ...defaultConfig },
    g = generator();
  vi.spyOn(g, "waterLevel").mockReturnValue(0);
  const forest = new DistantVegetation(scene, config),
    data = generateDistantForest(g, 0, 0, samples());
  forest.attach("0,0", 0, 0, data);
  forest.update(new THREE.Vector3(), 1000, false);
  expect(scene.children).toHaveLength(1);
  const mesh = scene.children[0] as THREE.InstancedMesh;
  expect(mesh.isInstancedMesh).toBe(true);
  expect(mesh.children).toHaveLength(0);
  expect(mesh.matrixAutoUpdate).toBe(false);
  expect(forest.material.transparent).toBe(false);
  expect(mesh.castShadow).toBe(false);
  const positions = mesh.geometry.getAttribute(
      "position",
    ) as THREE.BufferAttribute,
    version = positions.version,
    matrix = mesh.matrix.clone(),
    instanceVersion = mesh.instanceMatrix.version,
    dispose = vi.spyOn(mesh.geometry, "dispose");
  for (let i = 1; i < 60; i++)
    forest.update(new THREE.Vector3(), 1000 + i * 16.67, false);
  expect(mesh.matrix).toEqual(matrix);
  expect(positions.version).toBe(version);
  expect(mesh.instanceMatrix.version).toBe(instanceVersion);
  forest.update(new THREE.Vector3(20000, 0, 0), 3000, false);
  expect(mesh.visible).toBe(false);
  forest.remove("0,0");
  expect(dispose).not.toHaveBeenCalled();
  expect(forest.stats.bytes).toBe(0);
  expect(scene.children).toHaveLength(0);
  forest.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);
});
it("suppresses legacy proxies over full-detail footprints", () => {
  const config = { ...defaultConfig, generatorVersion: 1 as const },
    g = generator(1);
  vi.spyOn(g, "waterLevel").mockReturnValue(0);
  const forest = new DistantVegetation(new THREE.Scene(), config);
  forest.attach("0,0", 0, 0, generateDistantForest(g, 0, 0, samples()));
  forest.setNearCoverage(
    new Set(
      Array.from(
        { length: 100 },
        (_, i) => `${(i % 10) - 1},${Math.floor(i / 10) - 1}`,
      ),
    ),
  );
  const exposure = forest.patches
    .get("0,0")!
    .mesh.geometry.getAttribute("forestCoverage");
  expect(Array.from(exposure.array).every((v) => v === 0)).toBe(true);
  forest.dispose();
});
it("scales down under sustained pressure and recovers slowly with hysteresis", () => {
  const q = new ForestQuality();
  for (let i = 0; i < 400; i++) q.update(0.04, 16.67, true);
  expect(q.target).toBeLessThan(1);
  const low = q.target;
  for (let i = 0; i < 180; i++) q.update(1 / 60, 16.67, true);
  expect(q.target).toBe(low);
  for (let i = 0; i < 3600; i++) q.update(1 / 120, 16.67, true);
  expect(q.target).toBeGreaterThan(low);
  const before = q.target;
  q.update(10, 16.67, true);
  expect(q.target).toBe(before);
});
it("quality decisions do not depend on display frame rate for equivalent pressure", () => {
  const a = new ForestQuality(),
    b = new ForestQuality();
  for (let i = 0; i < 900; i++) a.update(1 / 30, 1000 / 60, true);
  for (let i = 0; i < 1800; i++) b.update(1 / 60, 1000 / 120, true);
  expect(a.target).toBeCloseTo(b.target, 5);
});
it("also reduces quality at sustained single-digit FPS", () => {
  const q = new ForestQuality();
  for (let i = 0; i < 150; i++) q.update(0.2, 16.67, true);
  expect(q.target).toBeLessThan(0.5);
});
