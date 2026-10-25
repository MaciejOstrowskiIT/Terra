import { generateGrassTile, type GrassTileInput } from "../world/GrassTileData";
self.onmessage = (event: MessageEvent<GrassTileInput>) => {
  const result = generateGrassTile(event.data);
  self.postMessage(result, {
    transfer: [result.matrices.buffer, result.colors.buffer],
  });
};
