import { generateCaveData } from "../underground/CaveGeneration";
import type { CaveRequest, CaveResponse } from "../underground/CaveTypes";
self.onmessage = (event: MessageEvent<CaveRequest>) => {
  const { id, epoch, x, z, config } = event.data;
  const started = performance.now();
  try {
    const data = generateCaveData(config, x, z),
      response: CaveResponse = {
        id,
        epoch,
        x,
        z,
        data,
        generationMs: performance.now() - started,
      };
    self.postMessage(response, {
      transfer: data
        ? [
            data.positions.buffer,
            data.normals.buffer,
            data.colors.buffer,
            data.entryGlow.buffer,
            data.indices.buffer,
            data.water.buffer,
          ]
        : [],
    });
  } catch (error) {
    self.postMessage({
      id,
      epoch,
      x,
      z,
      error: String(error),
    } satisfies CaveResponse);
  }
};
