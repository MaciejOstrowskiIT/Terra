import { seededRandom } from "../utils/SeededRandom";
import { treeHabitat, treeSpecies } from "./TreeHabitat";
import type { BiomeSample } from "./WorldGenerator";
import type { TerrainGenerator } from "./TerrainGenerator";

/** Four crown instances describe a stand, never persistent gameplay trees. */
export interface ForestData {
  matrices: Float32Array;
  colors: Float32Array;
  anchors: Float32Array;
  /** Stable priority [0,1], detail tier [0,2], attachment timestamp. */
  parameters: Float32Array;
  clusters: number;
}
export interface ForestSample {
  x: number;
  y: number;
  z: number;
  slope: number;
  biome: BiomeSample;
}
export const FOREST_CROWNS = 4;
export const FOREST_CROWN_TRIANGLES = 15;

/** Worker-only aggregation reuses horizon height, normal and biome samples. */
export function generateDistantForest(
  g: TerrainGenerator,
  tx: number,
  tz: number,
  samples: ForestSample[],
): ForestData {
  const clusters: {
    sample: ForestSample;
    rank: number;
    variant: number;
    seed: string;
  }[] = [];
  for (const s of samples) {
    const seed = `${g.config.seed}:g${g.version}:forest:${tx},${tz}:${s.x},${s.z}`,
      random = seededRandom(seed),
      variant = random();
    if (
      g.config.vegetationDensity <= 0 ||
      random() >
        Math.min(
          0.94,
          (0.12 + s.biome.forest * 1.1) * g.config.vegetationDensity,
        )
    )
      continue;
    const wx = tx * g.config.chunkSize * 8 + s.x,
      wz = tz * g.config.chunkSize * 8 + s.z;
    if (
      !treeHabitat(
        g.version,
        g.config,
        s.biome,
        s.y,
        s.slope,
        g.waterLevel(wx, wz),
        variant,
      ) ||
      variant > 0.95
    )
      continue;
    clusters.push({ sample: s, rank: random(), variant, seed });
  }
  clusters.sort((a, b) => a.rank - b.rank);
  const count = clusters.length * FOREST_CROWNS,
    matrices = new Float32Array(count * 16),
    colors = new Float32Array(count * 3),
    anchors = new Float32Array(count * 3),
    parameters = new Float32Array(count * 3);
  let index = 0;
  for (const { sample: s, rank, variant, seed } of clusters) {
    const random = seededRandom(seed + ":crowns"),
      species = treeSpecies(s.biome, variant),
      pine = species === "pine" || species === "snow-pine",
      tint =
        species === "autumn"
          ? [0.39, 0.2, 0.07]
          : species === "snow-pine"
            ? [0.4, 0.48, 0.42]
            : species === "dead"
              ? [0.19, 0.17, 0.12]
              : [0.1, 0.2, 0.105],
      jitterX = (random() - 0.5) * 30,
      jitterZ = (random() - 0.5) * 30;
    for (let crown = 0; crown < FOREST_CROWNS; crown++, index++) {
      const angle = random() * Math.PI * 2,
        spread = crown ? 8 + random() * 11 : 0,
        x = s.x + jitterX + Math.sin(angle) * spread,
        z = s.z + jitterZ + Math.cos(angle) * spread,
        width = (3.5 + random() * 3) * (pine ? 0.85 : 1),
        height = (11 + random() * 10) * (pine ? 1.1 : 1),
        wx = tx * g.config.chunkSize * 8 + x,
        wz = tz * g.config.chunkSize * 8 + z,
        ground = g.height(wx, wz),
        valid = treeHabitat(
          g.version,
          g.config,
          s.biome,
          ground,
          s.slope,
          g.waterLevel(wx, wz),
          variant,
        ),
        y = ground - 1.5,
        shade = 0.8 + random() * 0.4,
        scale = valid ? 1 : 0,
        c = Math.cos(angle),
        a = Math.sin(angle),
        o = index * 16;
      // Column-major transforms, populated once in the worker without Object3D allocations.
      matrices.set(
        [
          c * width * scale,
          0,
          -a * width * scale,
          0,
          0,
          height * scale,
          0,
          0,
          a * width * scale,
          0,
          c * width * scale,
          0,
          x,
          y,
          z,
          1,
        ],
        o,
      );
      anchors.set([x, y, z], index * 3);
      colors.set(
        [tint[0] * shade, tint[1] * shade, tint[2] * shade],
        index * 3,
      );
      parameters.set(
        [rank, crown === 0 ? 0 : crown === 1 ? 1 : 2, 0],
        index * 3,
      );
    }
  }
  return { matrices, colors, anchors, parameters, clusters: clusters.length };
}
