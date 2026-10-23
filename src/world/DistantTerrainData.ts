import type { TerrainGenerator } from "./TerrainGenerator";
import type { ChunkData } from "./types";
import {
  generateDistantForest,
  type ForestSample,
} from "./DistantVegetationData";

export const HORIZON_SPAN = 8;
export const HORIZON_SEGMENTS = 32;
/** Visual-only sampling. Never generates full chunks, resource trees, river meshes or physics. */
export function generateDistantTerrain(
  g: TerrainGenerator,
  tx: number,
  tz: number,
  metrics?: { forestMs: number },
): ChunkData {
  const size = g.config.chunkSize * HORIZON_SPAN,
    n = HORIZON_SEGMENTS,
    step = size / n;
  const positions = new Float32Array((n + 1) ** 2 * 3),
    normals = new Float32Array(positions.length),
    colors = new Float32Array(positions.length);
  const indices = new Uint32Array(n * n * 6);
  const forestSamples: ForestSample[] = [];
  for (let z = 0; z <= n; z++)
    for (let x = 0; x <= n; x++) {
      const wx = tx * size + x * step,
        wz = tz * size + z * step,
        h = g.height(wx, wz);
      const dx = (g.height(wx + 8, wz) - g.height(wx - 8, wz)) / 16,
        dz = (g.height(wx, wz + 8) - g.height(wx, wz - 8)) / 16;
      const inv = 1 / Math.hypot(dx, 1, dz),
        i = (z * (n + 1) + x) * 3;
      positions.set([x * step, h, z * step], i);
      normals.set([-dx * inv, inv, -dz * inv], i);
      const slope = Math.hypot(dx, dz),
        biome = g.biomes.sample(wx, wz, h, slope);
      colors.set(biome.color, i);
      // 256 candidates/km² at the default chunk size. Reuse samples, never enumerate full trees.
      if (x % 2 === 1 && z % 2 === 1)
        forestSamples.push({
          x: x * step,
          y: h,
          z: z * step,
          slope,
          biome,
        });
    }
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      const a = z * (n + 1) + x,
        b = a + n + 1;
      indices.set([a, b, a + 1, a + 1, b, b + 1], (z * n + x) * 6);
    }
  const started = performance.now(),
    forest = generateDistantForest(g, tx, tz, forestSamples);
  if (metrics) metrics.forestMs = performance.now() - started;
  return {
    positions,
    normals,
    colors,
    indices,
    gridResolution: n,
    details: [],
    forest,
  };
}

/** Aligned cells permit exact holes beneath the loaded base chunks. Vertical seams hide tessellation differences. */
export function distantTerrainIndices(
  tx: number,
  tz: number,
  covered: ReadonlySet<string>,
): Uint32Array {
  const n = HORIZON_SEGMENTS,
    stride = n + 1,
    base = stride * stride,
    output: number[] = [];
  const visible = (x: number, z: number) =>
    x >= 0 &&
    z >= 0 &&
    x < n &&
    z < n &&
    !covered.has(
      `${tx * HORIZON_SPAN + Math.floor((x * HORIZON_SPAN) / n)},${tz * HORIZON_SPAN + Math.floor((z * HORIZON_SPAN) / n)}`,
    );
  const skirt = (a: number, b: number) =>
    output.push(a, b, a + base, b, b + base, a + base);
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      if (!visible(x, z)) continue;
      const a = z * stride + x,
        b = a + stride;
      output.push(a, b, a + 1, a + 1, b, b + 1);
      if (!visible(x - 1, z)) skirt(b, a);
      if (!visible(x + 1, z)) skirt(a + 1, b + 1);
      if (!visible(x, z - 1)) skirt(a, a + 1);
      if (!visible(x, z + 1)) skirt(b + 1, b);
    }
  return new Uint32Array(output);
}
