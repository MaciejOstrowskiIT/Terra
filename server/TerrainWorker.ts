import { parentPort, workerData } from "node:worker_threads";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
const generator = new TerrainGenerator(workerData);
parentPort!.on("message", (job: { x: number; z: number }) => {
  try {
    const data = generator.generateChunk(job.x, job.z, true);
    parentPort!.postMessage({ ...job, data });
  } catch (error) {
    parentPort!.postMessage({ ...job, error: String(error) });
  }
});
