import { describe, it, expect } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { ContinentalGenerator } from "../src/world/ContinentalGenerator";
import { RiverHydrology } from "../src/world/RiverHydrology";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { defaultConfig, type ChunkData } from "../src/world/types";
import { WaterVolumeSystem } from "../src/water/WaterVolumeSystem";
import {
  generationMetadata,
  readGenerationMetadata,
} from "../src/world/GenerationMetadata";
import { drainageTerrain } from "../src/world/DrainageTerrain";
const config = { ...defaultConfig, seed: "ggagag", vegetationDensity: 0 };
const physical = () => new ContinentalGenerator({ ...config, waterVersion: 4 });
function ground(data: ChunkData, x: number, z: number): number {
  const n = Math.round(Math.sqrt(data.positions.length / 3)) - 1,
    step = config.chunkSize / n,
    ix = Math.min(n - 1, Math.floor(x / step)),
    iz = Math.min(n - 1, Math.floor(z / step)),
    u = x / step - ix,
    v = z / step - iz,
    a = iz * (n + 1) + ix,
    h = (i: number) => data.positions[i * 3 + 1];
  return u + v <= 1
    ? h(a) * (1 - u - v) + h(a + 1) * u + h(a + n + 1) * v
    : h(a + 1) * (1 - v) + h(a + n + 1) * (1 - u) + h(a + n + 2) * (u + v - 1);
}
function covers(p: Float32Array, x: number, z: number): boolean {
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i],
      az = p[i + 2],
      bx = p[i + 3],
      bz = p[i + 5],
      cx = p[i + 6],
      cz = p[i + 8],
      d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d,
      v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (u >= 0 && v >= 0 && u + v <= 1) return true;
  }
  return false;
}
describe("physically contained rivers", () => {
  it("removes the reported ggagag floating reach from both rendering and swimming, preserving saved terrain", () => {
    const t = new TerrainGenerator({ ...config, waterVersion: 2 }),
      g = t.implementation as ContinentalGenerator;
    expect(g.height(808, 541)).toBeCloseTo(5.472100643908487, 10);
    expect(g.point(808, 541).level).toBeCloseTo(6.98106768689991, 10);
    expect(g.waterPoint(808, 541).shore).toBeGreaterThan(0);
    const water = new WaterVolumeSystem(() => t);
    expect(water.query(808, 6, 541).isInside).toBe(false);
    expect(water.query(808, 6, 541).depth).toBe(0);
    expect(covers(g.generateChunk(6, 4, false).waterPositions!, 40, 29)).toBe(
      false,
    );
    expect(g.height(808, 537)).toBeCloseTo(5.365035558860239, 10);
  });
  it("keeps v3 saved bank heights and version metadata unchanged", () => {
    expect(
      new ContinentalGenerator({ ...config, waterVersion: 3 }).height(808, 541),
    ).toBeCloseTo(5.517460002654258, 10);
    expect(
      readGenerationMetadata(generationMetadata({ ...config, waterVersion: 3 }))
        .waterVersion,
    ).toBe(3);
    const old = generationMetadata({ ...config, waterVersion: 2 });
    delete old.waterVersion;
    expect(readGenerationMetadata(old).waterVersion).toBe(2);
    expect(generationMetadata(config).waterVersion).toBe(5);
  });
  it("carves new channels without raising river beds or building aqueducts over valleys", () => {
    for (const seed of [
      "ggagag",
      "alpine-2408",
      "water-stage-137-gl-preview",
    ]) {
      const g = new ContinentalGenerator({ ...config, seed, waterVersion: 4 });
      let wet = 0;
      for (let z = 384; z <= 640; z += 4)
        for (let x = 640; x <= 896; x += 4) {
          const s = g.point(x, z),
            base = g.base.height(x, z);
          expect(s.height).toBeLessThanOrEqual(base + 1e-8);
          if (s.shore < -0.5 && s.level > config.seaLevel + 0.01) {
            wet++;
            expect(s.level).toBeLessThan(base);
          }
        }
      if (seed === "ggagag") expect(wet).toBeGreaterThan(10);
    }
  });
  it("routes overlapping drainage footprints towards the real low point rather than false equal-height lakes", () => {
    const t = drainageTerrain(
      {
        config,
        height: (x: number, z: number) => 100 + (x * x + z * z) * 0.001,
        climate: () => ({ temperature: 0.5, moisture: 0.5 }),
      },
      48,
    );
    expect(t.height(48, 0)).toBeGreaterThan(t.height(0, 0));
    expect(t.height(0, 48)).toBeGreaterThan(t.height(0, 0));
  });
  it("retains monotone downstream levels and joins with bounded, deterministic drainage", () => {
    const a = physical(),
      b = physical(),
      h = a.hydrology as RiverHydrology,
      j = b.hydrology as RiverHydrology;
    j.sample(-800, 900, b.base.height(-800, 900));
    expect(a.point(786, 512)).toEqual(b.point(786, 512));
    let rivers = 0;
    for (let z = 8; z <= 13; z++)
      for (let x = 13; x <= 18; x++) {
        const r = h.feature(x, z).river;
        if (!r) continue;
        rivers++;
        let last = Infinity;
        for (let i = 0; i <= 16; i++) {
          const p = h.profile(
            r,
            r.ax + ((r.bx - r.ax) * i) / 16,
            r.az + ((r.bz - r.az) * i) / 16,
          );
          expect(p.level).toBeLessThanOrEqual(last + 1e-7);
          last = p.level;
        }
        const downstream = h.feature(
            Math.round(r.bx / h.spacing),
            Math.round(r.bz / h.spacing),
          ),
          next = downstream.river;
        if (r.bh > 0) expect(Boolean(next || downstream.lake)).toBe(true);
        if (next)
          expect(h.profile(r, r.bx, r.bz).level).toBeCloseTo(
            h.profile(next, next.ax, next.az).level,
            10,
          );
      }
    expect(rivers).toBeGreaterThan(0);
    expect(h.cachedNodes).toBeLessThanOrEqual(h.maxNodes);
  });
  it.each([4, 5] as const)(
    "clips actual water triangles to rendered and Rapier heightmaps at each LOD (v%s)",
    (version) => {
      const g = new ContinentalGenerator({ ...config, waterVersion: version });
      for (const segments of [16, 64]) {
        const d = g.generateChunk(6, 4, false, segments),
          p = d.waterPositions!;
        expect(p.length).toBeGreaterThan(0);
        expect(d.waterAttributes!.length).toBe(p.length);
        for (let i = 0; i < p.length; i += 9) {
          const x = (p[i] + p[i + 3] + p[i + 6]) / 3,
            z = (p[i + 2] + p[i + 5] + p[i + 8]) / 3,
            y = (p[i + 1] + p[i + 4] + p[i + 7]) / 3,
            bed = ground(d, x, z);
          expect(y).toBeGreaterThanOrEqual(bed - 0.001);
          expect(y).toBeLessThan(g.base.height(x + 768, z + 512) + 0.05);
          expect(y - bed).toBeLessThan(version === 4 ? 4 : 12);
          const area =
            (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]) -
            (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]);
          expect(area).toBeLessThanOrEqual(0);
        }
      }
    },
  );
  it("uses matching water vertices at chunk boundaries", () => {
    const g = physical(),
      a = g.generateChunk(6, 3, false).waterPositions!,
      b = g.generateChunk(6, 4, false).waterPositions!;
    const edge = (p: Float32Array, z: number) => {
      const values = new Set<string>();
      for (let i = 0; i < p.length; i += 3)
        if (Math.abs(p[i + 2] - z) < 1e-5)
          values.add(`${p[i].toFixed(4)},${p[i + 1].toFixed(4)}`);
      return [...values].sort();
    };
    expect(edge(a, 128).length).toBeGreaterThan(0);
    expect(edge(a, 128)).toEqual(edge(b, 0));
  });
  it("does not generate a whole macroregion just to display its name or climate", () => {
    const g = physical(),
      region = g.regions.get(808, 537, false);
    expect(g.hydrology.cachedNodes).toBe(0);
    expect(g.regions.get(808, 537)).toBe(region);
    expect(g.hydrology.cachedNodes).toBeGreaterThan(0);
    const count = region.edges.length;
    expect(count).toBeGreaterThan(0);
    g.regions.get(808, 537);
    expect(region.edges.length).toBe(count);
  });
  it.each([4, 5] as const)(
    "collides with the real rendered river bed (v%s)",
    async (version) => {
      await RAPIER.init();
      const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
      try {
        const d = new ContinentalGenerator({
          ...config,
          waterVersion: version,
        }).generateChunk(6, 4, false);
        world.createCollider(
          RAPIER.ColliderDesc.trimesh(d.positions, d.indices).setTranslation(
            768,
            0,
            512,
          ),
        );
        world.step();
        const p = d.waterPositions!;
        let checked = 0;
        for (let i = 0; i < p.length && checked < 12; i += 9) {
          const x = (p[i] + p[i + 3] + p[i + 6]) / 3,
            z = (p[i + 2] + p[i + 5] + p[i + 8]) / 3,
            y = (p[i + 1] + p[i + 4] + p[i + 7]) / 3,
            bed = ground(d, x, z);
          if (y - bed < 0.5) continue;
          const hit = world.castRay(
            new RAPIER.Ray(
              { x: x + 768, y: y + 1, z: z + 512 },
              { x: 0, y: -1, z: 0 },
            ),
            10,
            true,
          );
          expect(hit).not.toBeNull();
          expect(y + 1 - hit!.timeOfImpact).toBeCloseTo(bed, 4);
          checked++;
        }
        expect(checked).toBe(12);
      } finally {
        world.free();
      }
    },
  );
});
