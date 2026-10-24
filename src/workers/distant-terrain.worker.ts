import {
  GeneratedChunkCache,
  generatedChunkKey,
} from "../world/GeneratedChunkCache";
import { TerrainGenerator } from "../world/TerrainGenerator";
import { generateDistantTerrain } from "../world/DistantTerrainData";
import type { ChunkRequest, ChunkResponse } from "../world/types";
let generator: TerrainGenerator | undefined,
  epoch = -1;
const cache = new GeneratedChunkCache(
  "terra-generated-horizon-v1",
  16 * 1024 * 1024,
  256,
);
self.onmessage = async (event: MessageEvent<ChunkRequest>) => {
  const { id, epoch: requested, x, z, config } = event.data,
    started = performance.now();
  try {
    const cacheStarted = performance.now(),
      cacheKey = generatedChunkKey(event.data, "horizon");
    const cached =
      event.data.cache === false ? null : await cache.read(cacheKey);
    const cacheReadMs = performance.now() - cacheStarted;
    if (!cached && (!generator || epoch !== requested)) {
      generator = new TerrainGenerator(config);
      epoch = requested;
    }
    const metrics = { forestMs: 0 },
      data = cached ?? generateDistantTerrain(generator!, x, z, metrics);
    if (!cached && event.data.cache !== false) void cache.write(cacheKey, data);
    self.postMessage(
      {
        cacheHit: !!cached,
        cacheReadMs,
        id,
        epoch: requested,
        x,
        z,
        data,
        generationMs: performance.now() - started,
        forestGenerationMs: metrics.forestMs,
      } satisfies ChunkResponse,
      {
        transfer: [
          data.positions.buffer,
          data.normals.buffer,
          data.colors.buffer,
          data.indices.buffer,
          ...(data.forest
            ? [
                data.forest.matrices.buffer,
                data.forest.colors.buffer,
                data.forest.anchors.buffer,
                data.forest.parameters.buffer,
              ]
            : []),
        ],
      },
    );
  } catch (error) {
    self.postMessage({
      id,
      epoch: requested,
      x,
      z,
      error: String(error),
    } satisfies ChunkResponse);
  }
};
