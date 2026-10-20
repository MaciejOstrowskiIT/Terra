import { describe, it, expect } from "vitest";
import * as THREE from "three/webgpu";
import { defaultConfig } from "../src/world/types";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { terrainGeometry } from "../src/world/TerrainGeometry";
import { generateCaveNetwork } from "../src/underground/CaveNetworkGenerator";
import { CaveField } from "../src/underground/CaveField";
import { cutCaveEntrances } from "../src/underground/CaveSurface";
import { caveSkirtCuts, cutCaveSkirts } from "../src/underground/CaveSkirts";

describe("terrain skirts at cave openings", () => {
  it.each([
    [0, "x", 256],
    [3, "z", -256],
    [7, "x", 384],
  ] as const)(
    "does not draw a collision-free curtain through tunnel %i across %s=%i",
    (edgeIndex, axis, boundary) => {
      const terrain = new TerrainGenerator({
          ...defaultConfig,
          seed: "dupa2",
          caveVersion: 1,
        }),
        network = generateCaveNetwork(terrain, 0, -1)!,
        field = new CaveField(network, terrain),
        entry = network.entrances[0];
      const coordinate = axis === "x" ? 0 : 2,
        edge = network.edges[edgeIndex],
        segment = edge.points.findIndex(
          (p, i) =>
            i > 0 &&
            (p[coordinate] - boundary) *
              (edge.points[i - 1][coordinate] - boundary) <=
              0,
        ),
        a = edge.points[segment - 1],
        b = edge.points[segment],
        t = (boundary - a[coordinate]) / (b[coordinate] - a[coordinate]),
        x = axis === "x" ? boundary : a[0] + (b[0] - a[0]) * t,
        z = axis === "z" ? boundary : a[2] + (b[2] - a[2]) * t,
        y = field.ground(x, z, a[1] + (b[1] - a[1]) * t) + 1.6;
      expect(field.density(x, y, z)).toBeLessThan(0);
      const cx =
          axis === "x" ? Math.floor(boundary / 128) - 1 : Math.floor(x / 128),
        cz =
          axis === "z" ? Math.floor(boundary / 128) - 1 : Math.floor(z / 128),
        data = terrain.generateChunk(cx, cz, false);
      data.indices = cutCaveEntrances(data, cx, cz, 128, network.entrances);
      const geometry = terrainGeometry(data, 128);
      cutCaveSkirts(
        geometry,
        data.indices,
        cx,
        cz,
        128,
        caveSkirtCuts([network]),
      );
      const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
        mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(cx * 128, 0, cz * 128);
      mesh.updateMatrixWorld(true);
      const ray = new THREE.Raycaster(
          new THREE.Vector3(
            x - (axis === "x" ? 2 : 0),
            y,
            z - (axis === "z" ? 2 : 0),
          ),
          new THREE.Vector3(axis === "x" ? 1 : 0, 0, axis === "z" ? 1 : 0),
          0,
          4,
        ),
        hits = ray.intersectObject(mesh);
      try {
        expect(
          hits.filter((hit) => (hit.faceIndex ?? 0) >= data.indices.length / 3),
        ).toHaveLength(0);
      } finally {
        geometry.dispose();
        material.dispose();
      }
    },
  );
  it("keeps surface indices and unaffected skirts, and restores skirts when the cave unloads", () => {
    const terrain = new TerrainGenerator({
        ...defaultConfig,
        seed: "skirts-flat",
        generatorVersion: 1,
        amplitude: 0,
        heightScale: 100,
        seaLevel: -50,
      }),
      data = terrain.generateChunk(0, 0, false),
      geometry = terrainGeometry(data, 128),
      original = new Uint32Array(geometry.index!.array),
      positions = geometry.getAttribute("position"),
      material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      mesh = new THREE.Mesh(geometry, material),
      ray = (y: number, z = 64) =>
        new THREE.Raycaster(
          new THREE.Vector3(126, y, z),
          new THREE.Vector3(1, 0, 0),
          0,
          4,
        ).intersectObject(mesh);
    try {
      cutCaveSkirts(geometry, data.indices, 0, 0, 128, [
        { x0: 127, x1: 129, z0: 60, z1: 68, y0: -20, y1: -5 },
      ]);
      mesh.updateMatrixWorld(true);
      expect(ray(-10)).toHaveLength(0);
      expect(ray(-2).length).toBeGreaterThan(0);
      expect(ray(-25).length).toBeGreaterThan(0);
      expect(ray(-10, 40).length).toBeGreaterThan(0);
      expect(
        Array.from(geometry.index!.array.slice(0, data.indices.length)),
      ).toEqual(Array.from(data.indices));
      const count = geometry.getAttribute("position").count;
      for (const attribute of Object.values(geometry.attributes))
        expect(attribute.count).toBe(count);
      const p = geometry.getAttribute("position");
      for (let i = data.indices.length; i < geometry.index!.count; i += 3) {
        const a = geometry.index!.getX(i),
          b = geometry.index!.getX(i + 1),
          c = geometry.index!.getX(i + 2),
          ab = new THREE.Vector3()
            .fromBufferAttribute(p, b)
            .sub(new THREE.Vector3().fromBufferAttribute(p, a)),
          ac = new THREE.Vector3()
            .fromBufferAttribute(p, c)
            .sub(new THREE.Vector3().fromBufferAttribute(p, a));
        expect(ab.cross(ac).lengthSq()).toBeGreaterThan(1e-10);
      }
      cutCaveSkirts(geometry, data.indices, 0, 0, 128, []);
      expect(geometry.getAttribute("position")).toBe(positions);
      expect(geometry.index!.array).toEqual(original);
      expect(ray(-10).length).toBeGreaterThan(0);
    } finally {
      geometry.dispose();
      material.dispose();
    }
  });
  it("leaves an unrelated distant chunk untouched and makes repeated updates allocation-free", () => {
    const terrain = new TerrainGenerator({
        ...defaultConfig,
        generatorVersion: 1,
        amplitude: 0,
      }),
      data = terrain.generateChunk(10, 10, false),
      geometry = terrainGeometry(data, 128),
      index = geometry.index,
      position = geometry.getAttribute("position"),
      cuts = [{ x0: 127, x1: 129, z0: 60, z1: 68, y0: -20, y1: -5 }];
    cutCaveSkirts(geometry, data.indices, 10, 10, 128, cuts);
    cutCaveSkirts(geometry, data.indices, 10, 10, 128, cuts);
    expect(geometry.index).toBe(index);
    expect(geometry.getAttribute("position")).toBe(position);
    geometry.dispose();
  });
});
