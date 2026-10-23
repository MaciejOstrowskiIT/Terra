import { describe, it, expect } from "vitest";
import { ContinentalGenerator } from "../src/world/ContinentalGenerator";
import { RiverHydrology } from "../src/world/RiverHydrology";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { WaterField } from "../src/world/WaterField";
import { WaterVolumeSystem } from "../src/water/WaterVolumeSystem";
import { defaultConfig, type ChunkData } from "../src/world/types";
import { riverFixtures } from "./river-fixtures";

const config = {
  ...defaultConfig,
  waterVersion: 5 as const,
  vegetationDensity: 0,
};
const generator = (seed: string) =>
  new ContinentalGenerator({ ...config, seed });

function waterHeight(d: ChunkData, x: number, z: number): number | null {
  const p = d.waterPositions!;
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i],
      az = p[i + 2],
      bx = p[i + 3],
      bz = p[i + 5],
      cx = p[i + 6],
      cz = p[i + 8];
    if (
      x < Math.min(ax, bx, cx) - 1e-5 ||
      x > Math.max(ax, bx, cx) + 1e-5 ||
      z < Math.min(az, bz, cz) - 1e-5 ||
      z > Math.max(az, bz, cz) + 1e-5
    )
      continue;
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-10) continue;
    const a = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
    const b = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
    if (a >= -1e-6 && b >= -1e-6 && a + b <= 1.000001)
      return a * p[i + 1] + b * p[i + 4] + (1 - a - b) * p[i + 7];
  }
  return null;
}

function ground(d: ChunkData, x: number, z: number): number {
  const n = Math.sqrt(d.positions.length / 3) - 1,
    step = 128 / n;
  const ix = Math.min(n - 1, Math.floor(x / step)),
    iz = Math.min(n - 1, Math.floor(z / step));
  const u = x / step - ix,
    v = z / step - iz,
    a = iz * (n + 1) + ix;
  const h = (i: number) => d.positions[i * 3 + 1];
  return u + v <= 1
    ? h(a) * (1 - u - v) + h(a + 1) * u + h(a + n + 1) * v
    : h(a + 1) * (1 - v) + h(a + n + 1) * (1 - u) + h(a + n + 2) * (u + v - 1);
}

describe("shared river channel and water field", () => {
  it.each([
    ["ggagag", -480, -768],
    ["alpine-2408", 480, -1056],
    ["xddd", 576, 0],
  ] as const)(
    "keeps incoming banks continuous across positive and negative drainage-cell borders (%s)",
    (seed, ox, oz) => {
      const g = generator(seed);
      for (let z = oz; z <= oz + 192; z += 48)
        for (let x = ox; x <= ox + 192; x += 48)
          for (let k = 1; k < 48; k += 3) {
            for (const [ax, az, bx, bz] of [
              [x - 0.001, z + k, x + 0.001, z + k],
              [x + k, z - 0.001, x + k, z + 0.001],
            ]) {
              const a = g.point(ax, az),
                b = g.point(bx, bz);
              expect(
                Math.abs(a.height - b.height),
                `${seed}: ${ax},${az}`,
              ).toBeLessThan(0.03);
              if (a.shore <= 0 && b.shore <= 0)
                expect(Math.abs(a.level - b.level)).toBeLessThan(0.03);
            }
          }
    },
  );

  it("renders selected xddd tributaries continuously while removing the old parallel channels", () => {
    const g = generator("xddd"),
      h = g.hydrology as RiverHydrology;
    const chunks = new Map<string, ChunkData>();
    let checked = 0;
    expect(h.feature(15, 3).river).toBeUndefined();
    for (const r of riverFixtures(h, 4, (r) => r.bh > 1)) {
      expect(r).toBeDefined();
      for (let i = 0; i <= 60; i++) {
        const p = h.profile(
          r,
          r.ax + ((r.bx - r.ax) * i) / 60,
          r.az + ((r.bz - r.az) * i) / 60,
        );
        if (p.level <= 0.05) continue;
        for (const side of [-0.15, 0, 0.15]) {
          const x = p.x - p.vz * p.width * side,
            z = p.z + p.vx * p.width * side;
          const cx = Math.floor(x / 128),
            cz = Math.floor(z / 128),
            key = `${cx},${cz}`;
          let d = chunks.get(key);
          if (!d) {
            d = g.generateChunk(cx, cz, false, 16);
            chunks.set(key, d);
          }
          let surface = waterHeight(d, x - cx * 128, z - cz * 128);
          // The new coastal continuation merges into the real ocean plane.
          if (
            surface === null &&
            g.waterPoint(x, z).level === 0 &&
            ground(d, x - cx * 128, z - cz * 128) < -0.025
          )
            surface = 0;
          expect(surface, `xddd ${x},${z}`).not.toBeNull();
          expect(
            surface! - ground(d, x - cx * 128, z - cz * 128),
          ).toBeGreaterThan(0.024);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(600);
    // The reported viewpoint remains on its original hillside, not a flooded platform.
    expect(g.height(681, 80)).toBeCloseTo(49.24396631890721, 9);
  });

  it("continues false ocean terminals to a point actually below sea level", () => {
    const g = generator("xddd"),
      h = g.hydrology as RiverHydrology;
    const volumes = new WaterVolumeSystem(
      () => new TerrainGenerator({ ...config, seed: "xddd" }),
    );
    const outlets = riverFixtures(
      h,
      1,
      (r) => r.ah === 0 && g.base.height(r.ax, r.az) > 0,
    );
    for (const r of outlets) {
      expect(r).toBeDefined();
      expect(g.base.height(r.ax, r.az)).toBeGreaterThan(0);
      expect(r.ah).toBe(0);
      expect(r.bh).toBe(0);
      expect(g.base.height(r.bx, r.bz)).toBeLessThanOrEqual(0);
      for (let i = 0; i <= 24; i++) {
        const p = h.profile(
          r,
          r.ax + ((r.bx - r.ax) * i) / 24,
          r.az + ((r.bz - r.az) * i) / 24,
        );
        const s = g.waterPoint(p.x, p.z);
        expect(s.level).toBe(0);
        expect(s.height, `${p.x},${p.z}`).toBeLessThan(-0.025);
      }
    }
    // Use the real facade/volume system at the formerly blind sea-level node.
    expect(volumes.query(outlets[0].ax, -0.01, outlets[0].az).isInside).toBe(
      true,
    );
  });

  it.each(["xddd", "ggagag", "alpine-2408"])(
    "matches swimming depth and surface to actual triangles, including fractional shore points (%s)",
    (seed) => {
      const t = new TerrainGenerator({ ...config, seed }),
        g = t.implementation as ContinentalGenerator;
      const r = riverFixtures(
        g.hydrology as RiverHydrology,
        1,
        (r) => r.bh > 1,
      )[0];
      const cx = Math.floor((r.ax + r.bx) / 256),
        cz = Math.floor((r.az + r.bz) / 256);
      const volumes = new WaterVolumeSystem(() => t),
        d = g.generateChunk(cx, cz, false, 16);
      let checked = 0;
      for (let z = 0.37; z < 128; z += 3.73)
        for (let x = 0.71; x < 128; x += 3.91) {
          const wx = cx * 128 + x,
            wz = cz * 128 + z,
            s = g.waterPoint(wx, wz);
          const rendered = waterHeight(d, x, z);
          if (
            Math.abs(s.shore) < 0.0001 ||
            Math.abs(s.level - s.height - 0.025) < 0.0001
          )
            continue;
          const v = volumes.query(wx, s.level - 0.001, wz);
          expect(rendered !== null, `${seed} ${wx},${wz}`).toBe(
            s.shore <= 0 && s.level > 0 && s.level - s.height >= 0.025,
          );
          if (rendered !== null) {
            expect(v.isInside).toBe(true);
            expect(v.surfaceHeight).toBeCloseTo(rendered, 4);
            expect(v.bottomHeight).toBeCloseTo(ground(d, x, z), 5);
            expect(rendered).toBeLessThan(g.base.height(wx, wz) + 0.08);
            checked++;
          }
        }
      expect(checked).toBeGreaterThan(10);
    },
  );

  it("keeps sea-level channel collision detail when the ocean owns every water face", () => {
    const g = generator("ocean-mouth");
    // Isolate a channel entirely at sea level; the ocean supplies its water mesh.
    g.point = (x, z) => ({
      height: Math.min(1, (Math.abs(z - 64) - 3) * 0.5),
      level: 0,
      shore: Math.abs(z - 64) - 4,
      river: true,
      wetland: 1,
    });
    const d = g.generateChunk(0, 0, false, 16);
    expect(d.waterPositions!.length).toBe(0);
    expect(Math.sqrt(d.positions.length / 3) - 1).toBe(64);
    expect(ground(d, 32.3, 64.7)).toBeCloseTo(
      g.waterPoint(32.3, 64.7).height,
      5,
    );
  });

  it("reconstructs identical fields and chunk borders regardless of query or loading order", () => {
    const a = generator("xddd"),
      b = generator("xddd");
    b.generateChunk(5, 1, false, 16);
    for (let i = 0; i < 300; i++) b.waterPoint(i * 16, -i * 16);
    expect(a.generateChunk(5, 0, false, 16)).toEqual(
      b.generateChunk(5, 0, false, 16),
    );
    expect(b.waterField!.cachedBlocks).toBeLessThanOrEqual(
      b.waterField!.maxBlocks,
    );
    const edge = (d: ChunkData, z: number) => {
      const p = d.waterPositions!,
        values = new Set<string>();
      for (let i = 0; i < p.length; i += 3)
        if (Math.abs(p[i + 2] - z) < 1e-5)
          values.add(`${p[i].toFixed(4)},${p[i + 1].toFixed(4)}`);
      return [...values].sort();
    };
    const h = a.hydrology as RiverHydrology;
    const r = riverFixtures(
      h,
      1,
      (r) => r.bh > 1 && Math.floor(r.az / 128) !== Math.floor(r.bz / 128),
    )[0];
    const cx = Math.floor((r.ax + r.bx) / 256),
      cz = Math.floor(Math.min(r.az, r.bz) / 128);
    const bottom = edge(a.generateChunk(cx, cz, false, 16), 128);
    expect(bottom.length).toBeGreaterThan(0);
    expect(bottom).toEqual(edge(a.generateChunk(cx, cz + 1, false, 64), 0));
  });

  it("samples only one triangle on a cache miss and bounds retained vertex blocks", () => {
    let calls = 0;
    const field = new WaterField(() => {
      calls++;
      return { height: 1, level: 2, shore: -2, river: true, wetland: 1 };
    }, 0);
    field.sample(0.3, 0.7);
    expect(calls).toBe(3);
    field.sample(0.4, 0.6);
    expect(calls).toBe(3);
    for (let i = 0; i < 300; i++) field.sample(i * 16 + 0.3, 0.7);
    expect(field.cachedBlocks).toBe(field.maxBlocks);
    expect(calls).toBeLessThan(1000);
  });
});
