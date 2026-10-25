import { seededRandom } from "../utils/SeededRandom";
import type { ChunkData } from "./types";
export const GRASS_TILE_SIZE = 16;
export const GRASS_TILE_CANDIDATES = 4096;
export interface GrassTileInput {
  id: number;
  epoch: number;
  key: string;
  seed: string;
  version: number;
  x: number;
  z: number;
  segments: number;
  /** Per vertex: rendered height, continuous habitat coverage, ground RGB. */
  grid: Float32Array;
  /** Two bits per grid cell, matching the actual terrain index buffer. */
  valid: Uint8Array;
}
export interface GrassTileOutput {
  id: number;
  epoch: number;
  key: string;
  matrices: Float32Array;
  colors: Float32Array;
  ms: number;
}
export function terrainGrassMask(data: ChunkData, n: number): Uint8Array {
  const mask = new Uint8Array(n * n),
    stride = n + 1;
  const original = stride * stride;
  for (let i = 0; i < data.indices.length; i += 3) {
    const a = data.indices[i],
      b = data.indices[i + 1],
      c = data.indices[i + 2];
    if (a >= original || b >= original || c >= original) continue;
    const min = Math.min(a, b, c),
      x = min % stride,
      z = Math.floor(min / stride);
    const bottom = min + stride,
      right = min + 1,
      diagonal = min + stride - 1;
    const hasBottom = a === bottom || b === bottom || c === bottom;
    if (
      x < n &&
      z < n &&
      hasBottom &&
      (a === right || b === right || c === right)
    )
      mask[z * n + x] |= 1;
    // The second triangle's minimum is the top-right corner.
    if (
      x > 0 &&
      z < n &&
      (a === diagonal || b === diagonal || c === diagonal) &&
      hasBottom
    )
      mask[z * n + x - 1] |= 2;
  }
  return mask;
}
export function extractGrassTile(
  data: ChunkData,
  chunkSize: number,
  chunkX: number,
  chunkZ: number,
  x: number,
  z: number,
  mask: Uint8Array,
): Pick<GrassTileInput, "grid" | "segments" | "valid"> | null {
  const n =
    data.gridResolution ??
    Math.round(Math.sqrt(data.grassCoverage?.length ?? 0)) - 1;
  const segments = (n * GRASS_TILE_SIZE) / chunkSize;
  const ox = ((x * GRASS_TILE_SIZE - chunkX * chunkSize) * n) / chunkSize;
  const oz = ((z * GRASS_TILE_SIZE - chunkZ * chunkSize) * n) / chunkSize;
  if (
    !data.grassCoverage ||
    !Number.isInteger(segments) ||
    !Number.isInteger(ox) ||
    !Number.isInteger(oz) ||
    segments < 1
  )
    return null;
  const grid = new Float32Array((segments + 1) ** 2 * 5),
    valid = new Uint8Array(segments * segments);
  for (let iz = 0; iz <= segments; iz++)
    for (let ix = 0; ix <= segments; ix++) {
      const source = (oz + iz) * (n + 1) + ox + ix,
        target = (iz * (segments + 1) + ix) * 5;
      grid[target] = data.positions[source * 3 + 1];
      grid[target + 1] = data.grassCoverage[source];
      grid.set(data.colors.subarray(source * 3, source * 3 + 3), target + 2);
      if (iz < segments && ix < segments)
        valid[iz * segments + ix] = mask[(oz + iz) * n + ox + ix];
    }
  return { grid, segments, valid };
}
export function generateGrassTile(input: GrassTileInput): GrassTileOutput {
  const started = performance.now(),
    random = seededRandom(
      `${input.seed}:g${input.version}:ground-grass:1:${input.x},${input.z}`,
    );
  const matrices = new Float32Array(GRASS_TILE_CANDIDATES * 16),
    colors = new Float32Array(GRASS_TILE_CANDIDATES * 3);
  const n = input.segments,
    step = GRASS_TILE_SIZE / n;
  let count = 0;
  for (let i = 0; i < GRASS_TILE_CANDIDATES; i++) {
    const x = random() * GRASS_TILE_SIZE,
      z = random() * GRASS_TILE_SIZE;
    const chance = random(),
      yaw = random() * Math.PI * 2,
      variant = random();
    const gx = x / step,
      gz = z / step,
      ix = Math.floor(gx),
      iz = Math.floor(gz),
      u = gx - ix,
      v = gz - iz;
    const second = u + v > 1,
      flag = second ? 2 : 1;
    if (!(input.valid[iz * n + ix] & flag)) continue;
    const a = (iz * (n + 1) + ix) * 5,
      b = a + 5,
      d = a + (n + 1) * 5,
      e = d + 5;
    const offsets = second ? [b, d, e] : [a, b, d];
    const weights = second ? [1 - v, 1 - u, u + v - 1] : [1 - u - v, u, v];
    const coverage = Math.min(...offsets.map((k) => input.grid[k + 1]));
    if (chance > coverage) continue;
    const h0 = input.grid[a],
      h1 = input.grid[b],
      h2 = input.grid[d],
      h3 = input.grid[e];
    const slope = second
      ? Math.hypot((h3 - h2) / step, (h3 - h1) / step)
      : Math.hypot((h1 - h0) / step, (h2 - h0) / step);
    if (slope > 0.8) continue;
    const height = offsets.reduce(
      (h, k, j) => h + input.grid[k] * weights[j],
      0,
    );
    const scale =
        (0.58 + variant * 0.64) * Math.min(1, Math.sqrt(coverage) * 1.5),
      c = Math.cos(yaw) * scale,
      s = Math.sin(yaw) * scale;
    const m = count * 16;
    matrices.set(
      [c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, x, height - 0.035, z, 1],
      m,
    );
    const r = offsets.reduce(
        (sum, k, j) => sum + input.grid[k + 2] * weights[j],
        0,
      ),
      g = offsets.reduce(
        (sum, k, j) => sum + input.grid[k + 3] * weights[j],
        0,
      );
    const dry = Math.min(1, Math.max(0, (r / Math.max(0.01, g) - 0.65) * 1.3));
    colors.set(
      [
        0.76 + variant * 0.2 + dry * 0.12,
        0.85 + variant * 0.12 - dry * 0.12,
        0.68 + variant * 0.18 - dry * 0.22,
      ],
      count * 3,
    );
    count++;
  }
  return {
    id: input.id,
    epoch: input.epoch,
    key: input.key,
    matrices: matrices.slice(0, count * 16),
    colors: colors.slice(0, count * 3),
    ms: performance.now() - started,
  };
}
