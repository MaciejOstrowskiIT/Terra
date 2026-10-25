import {
  GeneratedChunkCache,
  generatedChunkKey,
} from "../world/GeneratedChunkCache";
import { generationMetadata } from "../world/GenerationMetadata";
import { TerrainGenerator } from "../world/TerrainGenerator";
import { ContinentalGenerator } from "../world/ContinentalGenerator";
import type { ChunkRequest, ChunkResponse } from "../world/types";

let generator: TerrainGenerator | undefined;
let configKey = "";
const cache = new GeneratedChunkCache();
self.onmessage = async (event: MessageEvent<ChunkRequest>) => {
  const { id, epoch, x, z, config, detailLevel, segments } = event.data;
  const started = performance.now();
  try {
    const key = JSON.stringify({
      seed: config.seed,
      generation: generationMetadata(config, config.generatorVersion ?? 1),
    });
    const cacheStarted = performance.now();
    const cacheKey = generatedChunkKey(event.data);
    const cached =
      event.data.cache === false ? null : await cache.read(cacheKey);
    const cacheReadMs = performance.now() - cacheStarted;
    if (!cached && key !== configKey) {
      generator = new TerrainGenerator(config);
      configKey = key;
    }

    const data =
      cached ??
      generator!.generateChunk(
        x,
        z,
        detailLevel !== "far",
        segments,
        detailLevel === "far",
      );
    if (!cached && event.data.cache !== false) void cache.write(cacheKey, data);
    const response: ChunkResponse = {
      cacheHit: !!cached,
      cacheReadMs,
      id,
      epoch,
      x,
      z,
      detailLevel,
      data,
      waterGenerationMs:
        !cached && generator!.implementation instanceof ContinentalGenerator
          ? generator!.implementation.lastWaterGenerationMs
          : 0,
      generationMs: performance.now() - started,
    };
    self.postMessage(response, {
      transfer: [
        data.positions.buffer,
        data.normals.buffer,
        data.colors.buffer,
        data.indices.buffer,
        ...(data.waterPositions ? [data.waterPositions.buffer] : []),
        ...(data.waterAttributes ? [data.waterAttributes.buffer] : []),
        ...(data.biomeColors ? [data.biomeColors.buffer] : []),
        ...(data.grassCoverage ? [data.grassCoverage.buffer] : []),
        ...(data.riverSprings ?? []).flatMap((s) => [
          s.rocks.positions.buffer,
          s.rocks.normals.buffer,
          s.rocks.colors.buffer,
          s.rocks.indices.buffer,
          s.flowPositions.buffer,
          s.flowAttributes.buffer,
        ]),
      ],
    });
  } catch (e) {
    self.postMessage({
      id,
      epoch,
      x,
      z,
      detailLevel,
      error: String(e),
    } satisfies ChunkResponse);
  }
};
