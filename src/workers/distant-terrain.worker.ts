import { TerrainGenerator } from "../world/TerrainGenerator";
import { generateDistantTerrain } from "../world/DistantTerrainData";
import type { ChunkRequest, ChunkResponse } from "../world/types";
let generator: TerrainGenerator | undefined,
  epoch = -1;
self.onmessage = (event: MessageEvent<ChunkRequest>) => {
  const { id, epoch: requested, x, z, config } = event.data,
    started = performance.now();
  try {
    if (!generator || epoch !== requested) {
      generator = new TerrainGenerator(config);
      epoch = requested;
    }
    const metrics = { forestMs: 0 },
      data = generateDistantTerrain(generator, x, z, metrics);
    self.postMessage(
      {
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
