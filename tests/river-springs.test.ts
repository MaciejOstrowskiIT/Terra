import { describe, it, expect } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { ContinentalGenerator } from "../src/world/ContinentalGenerator";
import { RiverHydrology } from "../src/world/RiverHydrology";
import { defaultConfig } from "../src/world/types";

const config = {
  ...defaultConfig,
  seed: "ggagag",
  waterVersion: 5 as const,
  vegetationDensity: 0,
};
function fixture() {
  const g = new ContinentalGenerator(config),
    h = g.hydrology as RiverHydrology;
  for (let z = -10; z <= 10; z++)
    for (let x = -10; x <= 10; x++) {
      const r = h.feature(x, z).river;
      if (r && h.isHeadwater(r)) {
        const cx = Math.floor(r.ax / config.chunkSize),
          cz = Math.floor(r.az / config.chunkSize),
          d = g.generateChunk(cx, cz, false);
        const spring = d.riverSprings?.find(
          (s) => s.x === r.ax && s.z === r.az,
        );
        if (spring) return { g, h, r, cx, cz, d, spring };
      }
    }
  throw new Error("No source generated in fixture area");
}

describe("natural rivers and rocky springs", () => {
  it("puts persistent-looking springs at true headwaters, rather than at chunk cuts or tributary joins", () => {
    const { g, h, r, cx, cz, d, spring } = fixture();
    expect(h.incoming(r)).toHaveLength(0);
    expect(spring.flowPositions.length).toBeGreaterThan(0);
    expect(spring.rocks.positions.length).toBeGreaterThan(0);
    const p = g.waterPoint(spring.x, spring.z);
    expect(p.shore).toBeLessThanOrEqual(0);
    expect(p.level - p.height).toBeGreaterThan(0.025);
    expect(spring.y).toBeCloseTo(p.level, 4);
    expect(g.generateChunk(cx, cz, true).riverSprings).toEqual(d.riverSprings);
    const other = new ContinentalGenerator(config);
    other.generateChunk(cx + 1, cz + 1, false);
    expect(other.generateChunk(cx, cz, false, 16).riverSprings).toEqual(
      d.riverSprings,
    );
    for (const s of d.riverSprings!) {
      expect(Math.floor(s.x / 128)).toBe(cx);
      expect(Math.floor(s.z / 128)).toBe(cz);
      const edge = h.feature(
        Math.round(s.x / h.spacing),
        Math.round(s.z / h.spacing),
      ).river!;
      expect(h.incoming(edge)).toHaveLength(0);
    }
  });
  it("gives rock scenery real collision while leaving the flowing mouth open", async () => {
    await RAPIER.init();
    const { spring, cx, cz } = fixture(),
      rocks = spring.rocks;
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    try {
      const collider = world.createCollider(
        RAPIER.ColliderDesc.trimesh(
          rocks.positions,
          rocks.indices,
        ).setTranslation(cx * 128, 0, cz * 128),
      );
      const a = rocks.positions,
        i = rocks.indices;
      const center = [0, 1, 2].map(
        (k) => (a[i[0] * 3 + k] + a[i[1] * 3 + k] + a[i[2] * 3 + k]) / 3,
      );
      const normal = Array.from(rocks.normals.slice(0, 3));
      const ray = new RAPIER.Ray(
        {
          x: center[0] + cx * 128 + normal[0] * 0.2,
          y: center[1] + normal[1] * 0.2,
          z: center[2] + cz * 128 + normal[2] * 0.2,
        },
        { x: -normal[0], y: -normal[1], z: -normal[2] },
      );
      expect(collider.castRay(ray, 0.4, true)).toBeGreaterThanOrEqual(0);
      const [vx, vz] = spring.direction;
      const mouth = new RAPIER.Ray(
        { x: spring.x + vx * 4, y: spring.y + 0.35, z: spring.z + vz * 4 },
        { x: -vx, y: 0, z: -vz },
      );
      expect(collider.castRay(mouth, 3.8, true)).toBe(-1);
      expect(
        [...rocks.positions, ...rocks.normals, ...spring.flowPositions].every(
          Number.isFinite,
        ),
      ).toBe(true);
    } finally {
      world.free();
    }
  });
  it("varies bends, widths and opposite banks without moving connected endpoints", () => {
    const g = new ContinentalGenerator(config),
      h = g.hydrology as RiverHydrology;
    const signatures = new Set<string>(),
      widths: number[] = [];
    let joins = 0,
      curved = 0,
      unequal = 0;
    for (let z = -24; z <= 24; z++)
      for (let x = -24; x <= 24; x++) {
        const r = h.feature(x, z).river;
        if (!r || r.ah <= 0) continue;
        const mid = h.centerAt(r, 0.5),
          p = h.profile(r, mid.x, mid.z),
          a = h.centerAt(r, 0),
          b = h.centerAt(r, 1);
        expect(a).toEqual({ x: r.ax, z: r.az });
        expect(b).toEqual({ x: r.bx, z: r.bz });
        const dx = r.bx - r.ax,
          dz = r.bz - r.az,
          len = Math.hypot(dx, dz);
        const lateral =
          ((mid.x - (r.ax + r.bx) / 2) * -dz +
            (mid.z - (r.az + r.bz) / 2) * dx) /
          len;
        signatures.add(
          `${lateral.toFixed(1)}:${p.width.toFixed(1)}:${p.bankSkew?.toFixed(2)}`,
        );
        widths.push(p.width);
        if (Math.abs(lateral) > 1) curved++;
        if (Math.abs(p.bankSkew ?? 0) > 0.1) unequal++;
        const next = h.feature(
          Math.round(r.bx / 48),
          Math.round(r.bz / 48),
        ).river;
        if (next) {
          expect(h.profile(r, r.bx, r.bz).level).toBeCloseTo(
            h.profile(next, next.ax, next.az).level,
            7,
          );
          joins++;
        }
      }
    expect(signatures.size).toBeGreaterThan(20);
    expect(curved).toBeGreaterThan(10);
    expect(unequal).toBeGreaterThan(10);
    expect(Math.max(...widths) - Math.min(...widths)).toBeGreaterThan(4);
    expect(joins).toBeGreaterThan(10);
  });
});
