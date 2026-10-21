import { describe, it, expect } from "vitest";
import { ContinentalGenerator } from "../src/world/ContinentalGenerator";
import { RiverHydrology } from "../src/world/RiverHydrology";
import { riverSurface } from "../src/world/RiverSurface";
import { WaterContainment } from "../src/world/WaterContainment";
import { riverFixtures } from "./river-fixtures";
import { defaultConfig, type ChunkData } from "../src/world/types";
import {
  generationMetadata,
  readGenerationMetadata,
} from "../src/world/GenerationMetadata";
const config = { ...defaultConfig, seed: "ggagag", vegetationDensity: 0 };
const generator = (seed = config.seed, waterVersion: 4 | 5 = 5) =>
  new ContinentalGenerator({ ...config, seed, waterVersion });
function covers(data: ChunkData, x: number, z: number): boolean {
  const p = data.waterPositions!;
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i],
      az = p[i + 2],
      bx = p[i + 3],
      bz = p[i + 5],
      cx = p[i + 6],
      cz = p[i + 8],
      d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const a = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d,
      b = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (a >= -1e-6 && b >= -1e-6 && a + b <= 1.000001) return true;
  }
  return false;
}
describe("river continuity and varied beds", () => {
  it.each([4, 5] as const)(
    "keeps actual river centers wet at tributary joins across three seeds (v%s)",
    (waterVersion) => {
      let checked = 0;
      for (const seed of ["ggagag", "alpine-2408", "river-v3-tests"]) {
        const g = generator(seed, waterVersion),
          h = g.hydrology as RiverHydrology;
        for (let z = -12; z <= 12; z++)
          for (let x = -12; x <= 12; x++) {
            const r = h.feature(x, z).river;
            if (!r || r.ah <= 0.1) continue;
            for (let i = 1; i < 20; i++) {
              const p = h.profile(
                r,
                r.ax + ((r.bx - r.ax) * i) / 20,
                r.az + ((r.bz - r.az) * i) / 20,
              );
              if (p.level <= 0.05) continue;
              const s = g.waterPoint(p.x, p.z);
              expect(s.shore, `${seed} ${p.x},${p.z}`).toBeLessThanOrEqual(0);
              expect(
                s.level - s.height,
                `${seed} ${p.x},${p.z}`,
              ).toBeGreaterThan(0);
              checked++;
            }
          }
      }
      expect(checked).toBeGreaterThan(waterVersion === 5 ? 300 : 9000);
    },
  );
  it.each([4, 5] as const)(
    "renders real triangles through known broken tributary joins (v%s)",
    (version) => {
      for (const [seed, gx, gz] of [
        ["ggagag", -12, -12],
        ["alpine-2408", 8, 0],
        ["river-v3-tests", -4, -11],
      ] as const) {
        const g = generator(seed, version),
          h = g.hydrology as RiverHydrology,
          r =
            version === 5
              ? riverFixtures(
                  h,
                  1,
                  (r) => r.bh > 1 && h.incoming(r).length > 0,
                )[0]
              : h.feature(gx, gz).river!,
          chunks = new Map<string, ChunkData>();
        expect(r).toBeDefined();
        for (let i = 14; i <= 20; i++) {
          const p = h.profile(
              r,
              r.ax + ((r.bx - r.ax) * i) / 20,
              r.az + ((r.bz - r.az) * i) / 20,
            ),
            cx = Math.floor(p.x / 128),
            cz = Math.floor(p.z / 128),
            key = `${cx},${cz}`;
          let d = chunks.get(key);
          if (!d) {
            d = g.generateChunk(cx, cz, false);
            chunks.set(key, d);
          }
          expect(
            covers(d, p.x - cx * 128, p.z - cz * 128),
            `${seed} v${version} at ${p.x},${p.z}`,
          ).toBe(true);
        }
      }
    },
  );
  it("does not mistake a neighbouring carved channel for an uncontained natural bank", () => {
    const sample = {
      height: 1,
      level: 3,
      shore: -2,
      river: true,
      wetland: 1,
      bankAX: 0,
      bankAZ: 0,
      bankBX: 1,
      bankBZ: 0,
    };
    expect(
      new WaterContainment(
        () => sample,
        0,
        () => 4,
      ).resolve(sample).shore,
    ).toBe(-2);
    expect(
      new WaterContainment(
        () => sample,
        0,
        () => 2,
      ).resolve(sample).shore,
    ).toBeGreaterThan(0);
  });
  it("retains wet interiors when different clipping constraints reject each corner", () => {
    const g = {
      config: { ...config, chunkSize: 2 },
      waterPoint: (x: number, z: number) => ({
        level: 2,
        height: x === 0 && z === 0 ? 3 : 0,
        shore: x === 0 && z === 0 ? -2 : 1,
      }),
    } as unknown as ContinentalGenerator;
    const mesh = riverSurface(g, 0, 0, 1);
    expect(mesh.positions.length).toBeGreaterThan(0);
    expect([...mesh.positions, ...mesh.attributes].every(Number.isFinite)).toBe(
      true,
    );
  });
  it("joins inland water exactly to sea level instead of leaving an outlet gap", () => {
    const g = {
      config,
      waterPoint: (x: number, z: number) => ({
        level: 1 - x / 128,
        height: -2,
        shore: Math.abs(z - 64) - 8,
      }),
    } as unknown as ContinentalGenerator;
    const mesh = riverSurface(g, 0, 0, 64);
    let outlet = 0;
    for (let i = 0; i < mesh.positions.length; i += 3)
      if (mesh.positions[i] === 128 && mesh.positions[i + 1] === 0) outlet++;
    expect(outlet).toBeGreaterThan(0);
  });
  it("generates both shallow riffles and deep pools along the same reach with matching endpoint depths", () => {
    const g = generator(),
      h = g.hydrology as RiverHydrology;
    let varied = 0,
      joins = 0,
      min = Infinity,
      max = 0;
    for (let z = -24; z <= 24; z++)
      for (let x = -24; x <= 24; x++) {
        const r = h.feature(x, z).river;
        if (!r) continue;
        const depths = Array.from(
          { length: 21 },
          (_, i) =>
            h.profile(
              r,
              r.ax + ((r.bx - r.ax) * i) / 20,
              r.az + ((r.bz - r.az) * i) / 20,
            ).depth,
        );
        min = Math.min(min, ...depths);
        max = Math.max(max, ...depths);
        if (Math.max(...depths) - Math.min(...depths) > 0.8) varied++;
        const next = h.feature(
          Math.round(r.bx / h.spacing),
          Math.round(r.bz / h.spacing),
        ).river;
        if (next) {
          expect(h.profile(r, r.bx, r.bz).depth).toBeCloseTo(
            h.profile(next, next.ax, next.az).depth,
            10,
          );
          joins++;
        }
      }
    expect(varied).toBeGreaterThan(10);
    expect(joins).toBeGreaterThan(10);
    expect(min).toBeLessThan(0.6);
    expect(max).toBeGreaterThan(4);
  });
  it("carves actual deeper outer bends and shallower inner banks with matching material depth attributes", () => {
    const g = generator(),
      h = g.hydrology as RiverHydrology;
    let checked = 0;
    for (let z = -24; z <= 24 && checked < 4; z++)
      for (let x = -24; x <= 24 && checked < 4; x++) {
        const r = h.feature(x, z).river;
        if (!r || Math.abs(r.bend) < 1.5) continue;
        const p = h.profile(r, (r.ax + r.bx) / 2, (r.az + r.bz) / 2);
        if (p.depth < 1) continue;
        const side = Math.sign(p.bend),
          offset = p.width * 0.225;
        const outer = g.point(
            p.x - p.vz * offset * side,
            p.z + p.vx * offset * side,
          ),
          inner = g.point(
            p.x + p.vz * offset * side,
            p.z - p.vx * offset * side,
          );
        expect(outer.level - outer.height).toBeGreaterThan(
          inner.level - inner.height + 0.05,
        );
        checked++;
      }
    expect(checked).toBe(4);
    const d = g.generateChunk(6, 4, false),
      p = d.waterPositions!,
      a = d.waterAttributes!;
    expect(p.length).toBeGreaterThan(0);
    for (let i = 0; i < p.length; i += 3) {
      expect(a[i + 2]).toBeGreaterThanOrEqual(0.0249);
      expect(Number.isFinite(a[i + 2])).toBe(true);
    }
  });
  it("versions depth changes without silently replacing saved v4 terrain or settings", () => {
    expect(generationMetadata(config).waterVersion).toBe(5);
    const saved = generationMetadata({ ...config, waterVersion: 4 });
    expect(readGenerationMetadata(saved)).toEqual(saved);
    const a = generator(config.seed, 4),
      b = generator(config.seed, 4),
      c = generator(config.seed, 5);
    c.generateChunk(6, 4, false);
    expect(a.generateChunk(6, 4, false)).toEqual(b.generateChunk(6, 4, false));
    expect(c.generateChunk(6, 4, false).positions).not.toEqual(
      a.generateChunk(6, 4, false).positions,
    );
  });
});
