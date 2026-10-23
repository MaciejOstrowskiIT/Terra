import type { ChunkData } from "../world/types";

export interface TerrainColliderMesh {
  positions: Float32Array;
  indices: Uint32Array;
}
/** Exact triangles, partitioned spatially so one Rapier BVH build stays small.
 * Undefined yields let the caller budget the partitioning itself as well.
 * Clipped entrance/rim triangles use the same path; no heightfield resampling.
 */
export function* terrainColliderTiles(
  data: Pick<ChunkData, "positions" | "indices">,
  chunkSize: number,
): Generator<TerrainColliderMesh | undefined> {
  if (data.indices.length <= 3072) {
    yield data;
    return;
  }
  const tiles = new Map<
    number,
    {
      vertices: Map<number, number>;
      positions: number[];
      indices: number[];
    }
  >();
  const size = chunkSize / 4;
  for (let i = 0; i < data.indices.length; i += 3) {
    const a = data.indices[i],
      b = data.indices[i + 1],
      c = data.indices[i + 2];
    const cx =
      (data.positions[a * 3] + data.positions[b * 3] + data.positions[c * 3]) /
      3;
    const cz =
      (data.positions[a * 3 + 2] +
        data.positions[b * 3 + 2] +
        data.positions[c * 3 + 2]) /
      3;
    const key =
      Math.max(0, Math.min(3, Math.floor(cx / size))) +
      4 * Math.max(0, Math.min(3, Math.floor(cz / size)));
    let tile = tiles.get(key);
    if (!tile) {
      tile = { vertices: new Map(), positions: [], indices: [] };
      tiles.set(key, tile);
    }
    for (let corner = 0; corner < 3; corner++) {
      const vertex = data.indices[i + corner];
      let index = tile.vertices.get(vertex);
      if (index === undefined) {
        index = tile.vertices.size;
        tile.vertices.set(vertex, index);
        const at = vertex * 3;
        tile.positions.push(
          data.positions[at],
          data.positions[at + 1],
          data.positions[at + 2],
        );
      }
      tile.indices.push(index);
    }
    if (i % 192 === 0) yield;
  }
  for (const tile of tiles.values()) {
    yield {
      positions: new Float32Array(tile.positions),
      indices: new Uint32Array(tile.indices),
    };
  }
}
