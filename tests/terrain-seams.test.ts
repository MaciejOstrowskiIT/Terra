import { describe, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { TerrainSeams } from "../src/world/TerrainSeams";
import { terrainGeometry } from "../src/world/TerrainGeometry";
import { distantTerrainIndices } from "../src/world/DistantTerrainData";
import { TerrainMorph } from "../src/world/TerrainMorph";
import type { ChunkData } from "../src/world/types";
import type { ChunkManager } from "../src/world/ChunkManager";
import type { DistantTerrain } from "../src/world/DistantTerrain";

function data(n: number, x = 0, size = 128): ChunkData {
  const positions = new Float32Array((n + 1) ** 2 * 3),
    normals = new Float32Array(positions.length),
    colors = new Float32Array(positions.length).fill(0.4);
  for (let z = 0; z <= n; z++)
    for (let a = 0; a <= n; a++) {
      const i = (z * (n + 1) + a) * 3,
        wx = x + (a * size) / n,
        wz = (z * size) / n;
      positions.set(
        [(a * size) / n, Math.sin(wx * 0.11) * 7 + Math.cos(wz * 0.17) * 5, wz],
        i,
      );
      normals[i + 1] = 1;
    }
  const indices = [];
  for (let z = 0; z < n; z++)
    for (let a = 0; a < n; a++) {
      const i = z * (n + 1) + a;
      indices.push(i, i + n + 1, i + 1, i + 1, i + n + 1, i + n + 2);
    }
  return {
    positions,
    normals,
    colors,
    indices: Uint32Array.from(indices),
    gridResolution: n,
    details: [],
  };
}
function fixture(horizon = false, resolution = 64) {
  const fine = data(resolution),
    coarse = data(horizon ? 32 : 16, horizon ? 0 : 128, horizon ? 1024 : 128),
    scene = new THREE.Scene(),
    material = new THREE.MeshBasicNodeMaterial();
  const a = {
    data: fine,
    terrainMesh: new THREE.Mesh(terrainGeometry(fine, 128, false)),
    morph: { active: false },
  };
  const b = {
    data: coarse,
    mesh: new THREE.Mesh(terrainGeometry(coarse, horizon ? 1024 : 128, false)),
    morph: { active: false },
  };
  const chunks = {
    revision: 1,
    chunks: new Map([["0,0", a]]),
    distantChunks: new Map(horizon ? [] : [["1,0", b]]),
  };
  const far = {
    surfaceRevision: 1,
    patches: new Map(
      horizon
        ? [
            [
              "0,0",
              {
                data: coarse,
                mesh: b.mesh,
                geometry: b.mesh.geometry,
                surfaceIndices: distantTerrainIndices(0, 0, new Set(["0,0"])),
              },
            ],
          ]
        : [],
    ),
    batches: { changed: vi.fn(), flush: vi.fn() },
  };
  const seams = new TerrainSeams(scene, material, 128);
  return {
    fine,
    coarse,
    chunks,
    far,
    seams,
    a,
    b,
    update: () =>
      seams.update(
        chunks as unknown as ChunkManager,
        far as unknown as DistantTerrain,
      ),
  };
}
describe("terrain transition strips", () => {
  it("reuses retired ranges without drawing stale vertices or growing the buffer", () => {
    const f = fixture();
    const fine = {
      data: data(64, 512),
      terrainMesh: new THREE.Mesh(terrainGeometry(data(64, 512), 128, false)),
      morph: { active: false },
    };
    const coarse = {
      data: data(16, 640),
      mesh: new THREE.Mesh(terrainGeometry(data(16, 640), 128, false)),
      morph: { active: false },
    };
    f.chunks.chunks.set("4,0", fine);
    f.chunks.distantChunks.set("5,0", coarse);
    f.update();
    const geometry = f.seams.mesh.geometry,
      bytes = f.seams.stats.bytes;
    f.chunks.chunks.delete("0,0");
    f.chunks.distantChunks.delete("1,0");
    f.chunks.revision++;
    f.update();
    const p = geometry.getAttribute("position");
    for (let i = 0; i < geometry.drawRange.count; i++)
      expect(p.getX(geometry.index!.getX(i))).toBeGreaterThanOrEqual(640);
    const nextFine = {
      data: data(64, 1024),
      terrainMesh: new THREE.Mesh(terrainGeometry(data(64, 1024), 128, false)),
      morph: { active: false },
    };
    const nextCoarse = {
      data: data(16, 1152),
      mesh: new THREE.Mesh(terrainGeometry(data(16, 1152), 128, false)),
      morph: { active: false },
    };
    f.chunks.chunks.set("8,0", nextFine);
    f.chunks.distantChunks.set("9,0", nextCoarse);
    f.chunks.revision++;
    f.update();
    expect(f.seams.mesh.geometry).toBe(geometry);
    expect(f.seams.stats.bytes).toBe(bytes);
    for (let i = 0; i < geometry.drawRange.count; i++) {
      const id = geometry.index!.getX(i);
      expect(id).toBeLessThan(p.count);
      expect(Number.isFinite(p.getY(id))).toBe(true);
    }
    f.seams.dispose();
    for (const c of [f.a, fine, nextFine]) c.terrainMesh.geometry.dispose();
    for (const c of [f.b, coarse, nextCoarse]) c.mesh.geometry.dispose();
  });
  it("rebuilds and uploads only the changed surface, keeping unrelated ranges and masks cached", () => {
    const f = fixture();
    const fine = {
      data: data(64, 512),
      terrainMesh: new THREE.Mesh(terrainGeometry(data(64, 512), 128, false)),
      morph: { active: false },
    };
    const coarse = {
      data: data(16, 640),
      mesh: new THREE.Mesh(terrainGeometry(data(16, 640), 128, false)),
      morph: { active: false },
    };
    f.chunks.chunks.set("4,0", fine);
    f.chunks.distantChunks.set("5,0", coarse);
    f.update();
    const builds = f.seams.stats.rebuiltSurfaces,
      version = coarse.mesh.geometry.index!.version;
    const geometry = f.seams.mesh.geometry;
    expect(geometry.index!.usage).toBe(THREE.StaticDrawUsage);
    for (const a of Object.values(geometry.attributes))
      expect((a as THREE.BufferAttribute).usage).toBe(THREE.StaticDrawUsage);
    for (const a of Object.values(geometry.attributes))
      if (a instanceof THREE.BufferAttribute) a.clearUpdateRanges();
    f.a.terrainMesh.geometry.setAttribute(
      "position",
      f.a.terrainMesh.geometry.getAttribute("position").clone(),
    );
    f.chunks.revision++;
    f.update();
    expect(f.seams.stats.rebuiltSurfaces - builds).toBe(1);
    expect(f.seams.stats.updatedVertices).toBeLessThan(f.seams.stats.vertices);
    expect(coarse.mesh.geometry.index!.version).toBe(version);
    expect(f.seams.mesh.geometry).toBe(geometry);
    const stable = f.seams.stats.rebuiltSurfaces,
      p = geometry.getAttribute("position") as THREE.BufferAttribute,
      pv = p.version;
    // A loaded tile unrelated to either border must not trigger a retessellation.
    const extra = {
      data: data(64),
      terrainMesh: new THREE.Mesh(terrainGeometry(data(64), 128, false)),
      morph: { active: false },
    };
    f.chunks.chunks.set("20,20", extra);
    f.chunks.revision++;
    f.update();
    expect(f.seams.stats.rebuiltSurfaces).toBe(stable);
    expect(p.version).toBe(pv);
    f.seams.dispose();
    for (const c of f.chunks.chunks.values()) c.terrainMesh.geometry.dispose();
    for (const c of f.chunks.distantChunks.values()) c.mesh.geometry.dispose();
  });
  it("handles negative world coordinates and follows live LOD morph buffers", () => {
    const f = fixture();
    f.chunks.chunks.clear();
    f.chunks.chunks.set("-2,0", f.a);
    f.chunks.distantChunks.clear();
    f.chunks.distantChunks.set("-1,0", f.b);
    f.update();
    const builds = f.seams.stats.rebuilds,
      source = f.a.terrainMesh.geometry.getAttribute("position");
    const y = source.getY(18 * 65 + 64) + 2;
    source.setY(18 * 65 + 64, y);
    f.a.morph.active = true;
    f.update();
    const p = f.seams.mesh.geometry.getAttribute("position");
    let found = false;
    for (let i = 0; i < f.seams.stats.vertices; i++)
      if (Math.abs(p.getX(i) + 128) < 1e-5 && Math.abs(p.getZ(i) - 36) < 1e-5) {
        expect(p.getY(i)).toBeCloseTo(y, 5);
        found = true;
      }
    expect(found).toBe(true);
    expect(f.seams.stats.rebuilds).toBe(builds);
    f.seams.dispose();
    f.a.terrainMesh.geometry.dispose();
    f.b.mesh.geometry.dispose();
  });
  it("includes every fine boundary vertex for non-power-of-two resolution ratios", () => {
    const f = fixture(false, 20);
    f.update();
    const p = f.seams.mesh.geometry.getAttribute("position");
    for (let z = 0; z <= 20; z++) {
      let found = false;
      for (let i = 0; i < f.seams.stats.vertices; i++)
        if (
          Math.abs(p.getX(i) - 128) < 1e-5 &&
          Math.abs(p.getZ(i) - (z * 128) / 20) < 1e-4
        ) {
          expect(p.getY(i)).toBeCloseTo(
            f.fine.positions[(z * 21 + 20) * 3 + 1],
            4,
          );
          found = true;
        }
      expect(found).toBe(true);
    }
    f.seams.dispose();
    f.a.terrainMesh.geometry.dispose();
    f.b.mesh.geometry.dispose();
  });
  it.each([false, true])(
    "matches fine edges without vertical curtains, horizon=%s",
    (horizon) => {
      const f = fixture(horizon),
        original = f.fine.positions.slice(),
        indices = f.fine.indices.slice();
      f.update();
      expect(f.seams.mesh.visible).toBe(true);
      const g = f.seams.mesh.geometry,
        p = g.getAttribute("position"),
        idx = g.index!;
      let boundary = 0;
      for (let i = 0; i < f.seams.stats.vertices; i++)
        if (
          Math.abs(p.getX(i) - 128) < 1e-5 &&
          p.getZ(i) >= 0 &&
          p.getZ(i) <= 128
        ) {
          const v = p.getZ(i) / 2;
          if (Math.abs(v - Math.round(v)) < 1e-5) {
            expect(p.getY(i)).toBeCloseTo(
              f.fine.positions[(Math.round(v) * 65 + 64) * 3 + 1],
              5,
            );
            boundary++;
          }
        }
      expect(boundary).toBeGreaterThan(32);
      for (let i = 0; i < g.drawRange.count; i += 3) {
        const a = idx.getX(i),
          b = idx.getX(i + 1),
          c = idx.getX(i + 2),
          area =
            (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) -
            (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
        expect(area).toBeGreaterThan(1e-5);
      }
      expect(f.fine.positions).toEqual(original);
      expect(f.fine.indices).toEqual(indices);
      const builds = f.seams.stats.rebuilds,
        version = (p as THREE.BufferAttribute).version;
      f.update();
      expect(f.seams.stats.rebuilds).toBe(builds);
      expect((p as THREE.BufferAttribute).version).toBe(version);
      f.seams.dispose();
      f.a.terrainMesh.geometry.dispose();
      f.b.mesh.geometry.dispose();
    },
  );
  it("restores original coarse triangles on retirement and disposes its own geometry", () => {
    const f = fixture();
    f.update();
    expect(f.b.mesh.geometry.drawRange.count).toBeLessThan(
      f.coarse.indices.length,
    );
    f.chunks.chunks.clear();
    f.chunks.revision++;
    f.update();
    expect(f.seams.mesh.visible).toBe(false);
    expect(f.b.mesh.geometry.index!.array).toEqual(f.coarse.indices);
    const dispose = vi.spyOn(f.seams.mesh.geometry, "dispose");
    f.seams.dispose();
    expect(dispose).toHaveBeenCalledOnce();
    f.a.terrainMesh.geometry.dispose();
    f.b.mesh.geometry.dispose();
  });
  it("keeps cave holes out of both original and replacement triangles", () => {
    const f = fixture();
    f.coarse.indices = f.coarse.indices.slice(6 * 16); // remove the first entire row, including boundary cells
    f.b.mesh.geometry.setIndex(
      new THREE.BufferAttribute(f.coarse.indices.slice(), 1),
    );
    f.update();
    const p = f.seams.mesh.geometry.getAttribute("position");
    for (let i = 0; i < f.seams.stats.vertices; i++)
      expect(p.getZ(i)).toBeGreaterThanOrEqual(8);
    f.seams.dispose();
    f.a.terrainMesh.geometry.dispose();
    f.b.mesh.geometry.dispose();
  });
  it("pins shared grid edges while the interior morphs", () => {
    const previous = data(4),
      current = data(16),
      g = terrainGeometry(current, 128, false),
      m = new TerrainMorph(g);
    m.begin(previous, current, 128);
    const p = g.getAttribute("position");
    for (let z = 0; z <= 16; z++)
      expect(p.getY(z * 17)).toBe(current.positions[z * 17 * 3 + 1]);
    expect(p.getY(18)).not.toBe(current.positions[18 * 3 + 1]);
    g.dispose();
  });
});
