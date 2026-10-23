import * as THREE from "three/webgpu";
import { DetailResources, TerrainChunk } from "../src/world/TerrainChunk";
import type { ChunkData, Detail } from "../src/world/types";
const resources = new DetailResources(),
  material = new THREE.MeshStandardNodeMaterial();
const details: Detail[] = Array.from({ length: 1024 }, (_, i) => ({
  kind: "tree",
  species: "pine",
  x: 2 + (i % 32) * 4,
  y: 0,
  z: 2 + Math.floor(i / 32) * 4,
  scale: 1,
  rotation: i * 0.17,
  tint: 0.5,
  spawnIndex: i,
}));
const data: ChunkData = {
  positions: new Float32Array([0, 0, 0, 128, 0, 0, 0, 0, 128, 128, 0, 128]),
  normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
  colors: new Float32Array(12).fill(1),
  indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
  details,
};
const start = performance.now();
const chunk = new TerrainChunk(
  data,
  0,
  0,
  128,
  material,
  resources,
  "target-bench",
  () => false,
  () => false,
  2,
);
const creationMs = performance.now() - start;
const ray = new THREE.Raycaster();
ray.far = 3;
const hits: THREE.Intersection[] = [];
const accelerated = chunk as TerrainChunk & {
  raycastResources?: (r: THREE.Raycaster, h: THREE.Intersection[]) => number;
};
function run() {
  let checksum = 0,
    candidates = 0;
  const before = performance.now();
  for (let i = 0; i < 1200; i++) {
    const d = details[(i * 37) % details.length];
    ray.ray.origin.set(d.x, 2, d.z + 2);
    ray.ray.direction.set(i % 3 === 0 ? 0.4 : 0, 0, -1).normalize();
    hits.length = 0;
    if (accelerated.raycastResources)
      candidates += accelerated.raycastResources(ray, hits);
    else {
      ray.intersectObjects(chunk.resourceMeshes, false, hits);
      candidates += chunk.resourceMeshes.reduce((s, m) => s + m.count, 0);
    }
    hits.sort((a, b) => a.distance - b.distance);
    checksum += hits.length ? (hits[0].instanceId ?? 0) + 1 : 0;
  }
  return { ms: performance.now() - before, checksum, candidates };
}
run();
const rounds = Array.from({ length: 5 }, run);
console.log(
  JSON.stringify(
    {
      creationMs,
      queriesPerRound: 1200,
      instances: details.length,
      meshes: chunk.resourceMeshes.length,
      rounds,
    },
    null,
    2,
  ),
);
chunk.dispose();
resources.dispose();
material.dispose();
