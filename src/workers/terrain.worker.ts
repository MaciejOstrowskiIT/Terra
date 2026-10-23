import { generationMetadata } from "../world/GenerationMetadata";
import { TerrainGenerator } from "../world/TerrainGenerator";
import { ContinentalGenerator } from "../world/ContinentalGenerator";
import type { ChunkRequest, ChunkResponse } from "../world/types";

let generator: TerrainGenerator | undefined;
let configKey = "";
self.onmessage = (event: MessageEvent<ChunkRequest>) => {
  const { id, epoch, x, z, config, detailLevel, segments } = event.data;
  const started = performance.now();
  try {
    const key = JSON.stringify({
      seed: config.seed,
      generation: generationMetadata(config),
    });
    if (key !== configKey) {
      generator = new TerrainGenerator(config);
      configKey = key;
    }
    const data = generator!.generateChunk(
      x,
      z,
      detailLevel !== "far",
      segments,
      detailLevel === "far",
    );
    const response: ChunkResponse = {
      id,
      epoch,
      x,
      z,
      detailLevel,
      data,
      waterGenerationMs:
        generator!.implementation instanceof ContinentalGenerator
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
