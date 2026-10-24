import type { ChunkData } from "./types";
import { LegacyTerrainGenerator } from "./LegacyTerrainGenerator";
/** Reserved UI sandbox seed. Uses the existing heightmap/chunk/collider pipeline. */
export class BlankTerrainGenerator extends LegacyTerrainGenerator {
  override generateChunk(
    _cx: number,
    _cz: number,
    _includeDetails = true,
  ): ChunkData {
    const size = this.config.chunkSize,
      y = this.config.seaLevel + 8;
    return {
      gridResolution: 1,
      positions: new Float32Array([
        0,
        y,
        0,
        size,
        y,
        0,
        0,
        y,
        size,
        size,
        y,
        size,
      ]),
      normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
      colors: new Float32Array([
        0.18, 0.22, 0.18, 0.18, 0.22, 0.18, 0.18, 0.22, 0.18, 0.18, 0.22, 0.18,
      ]),
      indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
      details: [],
    };
  }
  override height(_x: number, _z: number): number {
    return this.config.seaLevel + 8;
  }
  override surface(
    _x: number,
    _z: number,
  ): { height: number; slope: number; normal: [number, number, number] } {
    return { height: this.config.seaLevel + 8, slope: 0, normal: [0, 1, 0] };
  }
}
