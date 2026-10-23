import * as THREE from "three/webgpu";
import { DetailResources, TerrainChunk } from "../src/world/TerrainChunk";
import type { ChunkData } from "../src/world/types";
const resources = new DetailResources(),
  material = new THREE.MeshStandardNodeMaterial();
const data: ChunkData = {
  positions: new Float32Array([0, 0, 0, 128, 0, 0, 0, 0, 128, 128, 0, 128]),
  normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
  colors: new Float32Array(12).fill(1),
  indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
  details: Array.from({ length: 2048 }, (_, i) => ({
    kind: "tree",
    species: "pine",
    x: (i % 32) * 4,
    y: 0,
    z: Math.floor(i / 32) * 2,
    scale: 1,
    rotation: i * 0.07,
    tint: 0.5,
    spawnIndex: i,
  })),
};
function run(staged: boolean) {
  const before = performance.now(),
    chunk = new TerrainChunk(
      data,
      0,
      0,
      128,
      material,
      resources,
      "budget",
      () => false,
      () => false,
      2,
      undefined,
      staged,
    ),
    terrainMs = performance.now() - before;
  const slices: number[] = [];
  while (chunk.detailsPending) {
    const start = performance.now();
    chunk.advanceDetails(start + 0.5);
    slices.push(performance.now() - start);
  }
  const result = {
    staged,
    constructorMs: terrainMs,
    totalWorkMs: terrainMs + slices.reduce((a, b) => a + b, 0),
    maxDetailSliceMs: slices.length ? Math.max(...slices) : null,
    slices: slices.length,
    resources: chunk.resourceInstances.size,
    instances: chunk.vegetationMeshes.reduce((n, m) => n + m.count, 0),
  };
  chunk.dispose();
  return result;
}
for (let i = 0; i < 3; i++) {
  run(false);
  run(true);
}
console.log(
  JSON.stringify(
    {
      type: "CPU-only synthetic 2048-tree chunk; 0.5ms soft detail budget; no GPU upload or Rapier",
      rounds: Array.from({ length: 5 }, () => [run(false), run(true)]),
    },
    null,
    2,
  ),
);
resources.dispose();
material.dispose();
