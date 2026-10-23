import { describe, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { DistantTerrainBatches } from "../src/world/DistantTerrainBatches";
import { distantTerrainIndices } from "../src/world/DistantTerrainData";

const VERTICES = 33 * 33 * 2;
function patch(x: number, z: number, birth = 3): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(VERTICES * 3);
  for (let i = 0; i < VERTICES; i++) {
    const vertex = i % (33 * 33),
      px = (vertex % 33) * 32,
      pz = Math.floor(vertex / 33) * 32;
    positions.set(
      [px, px * 0.01 + pz * 0.02 - (i >= 33 * 33 ? 128 : 0), pz],
      i * 3,
    );
  }
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute(
    "normal",
    new THREE.BufferAttribute(new Float32Array(VERTICES * 3).fill(0.5), 3),
  );
  geometry.setAttribute(
    "color",
    new THREE.BufferAttribute(new Float32Array(VERTICES * 3).fill(0.3), 3),
  );
  geometry.setAttribute(
    "streamBirth",
    new THREE.BufferAttribute(new Float32Array(VERTICES).fill(birth), 1),
  );
  const indices = distantTerrainIndices(x, z, new Set());
  geometry.setIndex(
    new THREE.BufferAttribute(new Uint32Array(32 * 32 * 30), 1),
  );
  geometry.index!.array.set(indices);
  geometry.setDrawRange(0, indices.length);
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry);
  mesh.position.set(x * 1024, 0, z * 1024);
  mesh.updateMatrixWorld(true);
  return mesh;
}
describe("distant terrain sector batching", () => {
  it("preserves world vertices, normals, colors, birth times, indices and bounds at negative coordinates", () => {
    const scene = new THREE.Scene(),
      material = new THREE.MeshBasicMaterial();
    const batches = new DistantTerrainBatches(scene, 1024, material);
    const meshes: THREE.Mesh[] = [];
    try {
      batches.setEnabled(true);
      for (let z = -2; z < 0; z++)
        for (let x = -2; x < 0; x++) {
          const mesh = patch(x, z, x + z + 10);
          meshes.push(mesh);
          batches.add(`${x},${z}`, x, z, mesh);
        }
      batches.flush();
      expect(batches.sectors.size).toBe(1);
      const sector = [...batches.sectors.values()][0];
      expect(sector.mesh.parent).toBe(scene);
      let indexOffset = 0;
      for (const source of sector.sources.values()) {
        expect(source.mesh.parent).toBeNull();
        for (const i of [0, 41, 1088, 1500, 2177]) {
          const input = source.mesh.geometry.getAttribute("position");
          const a = new THREE.Vector3()
            .fromBufferAttribute(input, i)
            .applyMatrix4(source.mesh.matrixWorld);
          const b = new THREE.Vector3()
            .fromBufferAttribute(sector.position, source.slot * VERTICES + i)
            .applyMatrix4(sector.mesh.matrixWorld);
          expect(a.toArray()).toEqual(b.toArray());
          for (const [name, output] of [
            ["normal", sector.normal],
            ["color", sector.color],
            ["streamBirth", sector.birth],
          ] as const)
            expect(output.getX(source.slot * VERTICES + i)).toBe(
              source.mesh.geometry.getAttribute(name).getX(i),
            );
        }
        const count = source.mesh.geometry.drawRange.count;
        const expected = Uint32Array.from(
          source.mesh.geometry.index!.array.slice(0, count),
          (i) => i + source.slot * VERTICES,
        );
        expect(
          sector.index.array.slice(indexOffset, indexOffset + count),
        ).toEqual(expected);
        indexOffset += count;
        const bounds = source.mesh.geometry
          .boundingSphere!.clone()
          .applyMatrix4(source.mesh.matrixWorld);
        const combined = sector.mesh.geometry
          .boundingSphere!.clone()
          .applyMatrix4(sector.mesh.matrixWorld);
        expect(
          bounds.center.distanceTo(combined.center) + bounds.radius,
        ).toBeLessThanOrEqual(combined.radius + 1e-8);
      }
      expect(sector.mesh.geometry.drawRange.count).toBe(indexOffset);
    } finally {
      batches.clear();
      for (const mesh of meshes) mesh.geometry.dispose();
      material.dispose();
    }
  });
  it("changes masks without uploading unchanged vertices, and removes stale triangles immediately", () => {
    const material = new THREE.MeshBasicMaterial(),
      batches = new DistantTerrainBatches(new THREE.Scene(), 1024, material);
    const a = patch(0, 0),
      b = patch(1, 0);
    try {
      batches.add("0,0", 0, 0, a);
      batches.add("1,0", 1, 0, b);
      batches.flush();
      const sector = [...batches.sectors.values()][0],
        version = sector.position.version;
      a.geometry.setDrawRange(0, 0);
      a.visible = false;
      batches.changed("0,0");
      batches.flush();
      expect(sector.mesh.geometry.drawRange.count).toBe(
        b.geometry.drawRange.count,
      );
      expect(sector.position.version).toBe(version);
      batches.remove("1,0");
      batches.flush();
      expect(sector.mesh.visible).toBe(false);
      a.visible = true;
      a.geometry.setDrawRange(0, distantTerrainIndices(0, 0, new Set()).length);
      batches.changed("0,0");
      batches.flush();
      expect(sector.mesh.visible).toBe(true);
      expect(sector.position.version).toBe(version);
    } finally {
      batches.clear();
      a.geometry.dispose();
      b.geometry.dispose();
      material.dispose();
    }
  });
  it("reuses a sector slot and disposes owned buffers exactly once on retirement", () => {
    const material = new THREE.MeshBasicMaterial(),
      batches = new DistantTerrainBatches(new THREE.Scene(), 1024, material);
    const a = patch(0, 0),
      b = patch(1, 0),
      replacement = patch(0, 0, 99);
    try {
      batches.add("0,0", 0, 0, a);
      batches.add("1,0", 1, 0, b);
      batches.flush();
      const sector = [...batches.sectors.values()][0],
        bytes = batches.stats.bytes;
      const dispose = vi.spyOn(sector.mesh.geometry, "dispose"),
        borrowed = vi.spyOn(a.geometry, "dispose");
      batches.remove("0,0");
      batches.add("0,0", 0, 0, replacement);
      batches.flush();
      expect(batches.stats.bytes).toBe(bytes);
      expect(sector.birth.getX(0)).toBe(99);
      batches.remove("1,0");
      batches.remove("0,0");
      expect(dispose).toHaveBeenCalledOnce();
      expect(borrowed).not.toHaveBeenCalled();
      expect(batches.stats.bytes).toBe(0);
      expect(batches.sectors.size).toBe(0);
      batches.clear();
      expect(dispose).toHaveBeenCalledOnce();
    } finally {
      batches.clear();
      for (const mesh of [a, b, replacement]) mesh.geometry.dispose();
      material.dispose();
    }
  });
  it("switches the reference view without rendering both representations", () => {
    const scene = new THREE.Scene(),
      material = new THREE.MeshBasicMaterial();
    const batches = new DistantTerrainBatches(scene, 1024, material),
      a = patch(0, 0);
    try {
      batches.add("0,0", 0, 0, a);
      batches.flush();
      const sector = [...batches.sectors.values()][0];
      expect(a.parent).toBe(scene);
      expect(sector.mesh.parent).toBeNull();
      batches.setEnabled(true);
      expect(a.parent).toBeNull();
      expect(sector.mesh.parent).toBe(scene);
      batches.setEnabled(false);
      expect(a.parent).toBe(scene);
      expect(sector.mesh.parent).toBeNull();
    } finally {
      batches.clear();
      a.geometry.dispose();
      material.dispose();
    }
  });
});
