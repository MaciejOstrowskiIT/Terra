import { MacroTerrain } from "./MacroTerrain";
import { RegionalHydrology, type WaterSample } from "./RegionalHydrology";
import { RiverHydrology } from "./RiverHydrology";
import { riverSurface } from "./RiverSurface";
import { WaterContainment } from "./WaterContainment";
import { WaterField } from "./WaterField";
import { MacroregionCache } from "./MacroregionCache";
import { ContinentalBiomes, biomeColors } from "./ContinentalBiomes";
import { generateVegetationV2 } from "./VegetationV2";
import { riverSprings } from "./RiverSprings";
import type { ChunkData, WorldConfig } from "./types";
import type { WorldGenerator, Surface } from "./WorldGenerator";
export class ContinentalGenerator implements WorldGenerator {
  lastWaterGenerationMs = 0;
  readonly version = 2 as const;
  readonly base: MacroTerrain;
  readonly hydrology: RegionalHydrology;
  readonly regions: MacroregionCache;
  readonly biomes: ContinentalBiomes;
  private containment: WaterContainment;
  readonly waterField?: WaterField;
  constructor(readonly config: WorldConfig) {
    this.base = new MacroTerrain(config);
    this.hydrology =
      (config.waterVersion ?? 2) >= 3
        ? new RiverHydrology(this.base, config, (config.waterVersion ?? 2) >= 4)
        : new RegionalHydrology(this.base, config);
    this.regions = new MacroregionCache(this.base, this.hydrology);
    this.biomes = new ContinentalBiomes(
      this.base,
      this.hydrology,
      config.waterVersion === 5 ? (x, z) => this.waterPoint(x, z) : undefined,
    );
    this.containment = new WaterContainment(
      (x, z) => this.point(x, z),
      config.seaLevel,
      (config.waterVersion ?? 2) >= 4
        ? (x, z) => this.base.height(x, z)
        : undefined,
    );
    if (config.waterVersion === 5)
      this.waterField = new WaterField(
        (x, z) => this.point(x, z),
        config.seaLevel,
      );
  }
  point(x: number, z: number): WaterSample {
    return this.hydrology.sample(x, z, this.base.height(x, z));
  }
  waterPoint(x: number, z: number): WaterSample {
    if (this.waterField) return this.waterField.sample(x, z);
    return this.containment.resolve(this.point(x, z));
  }
  height(x: number, z: number): number {
    return this.point(x, z).height;
  }
  waterLevel(x: number, z: number): number {
    const s = this.waterPoint(x, z);
    return s.shore <= 0
      ? Math.max(this.config.seaLevel, s.level)
      : this.config.seaLevel;
  }
  waterProximity(x: number, z: number): { level: number; distance: number } {
    const s = this.point(x, z);
    return { level: s.level, distance: Math.max(0, s.shore) };
  }
  surface(x: number, z: number): Surface {
    const dx = (this.height(x + 0.8, z) - this.height(x - 0.8, z)) / 1.6,
      dz = (this.height(x, z + 0.8) - this.height(x, z - 0.8)) / 1.6,
      inv = 1 / Math.hypot(dx, 1, dz);
    return {
      height: this.height(x, z),
      slope: Math.hypot(dx, dz),
      normal: [-dx * inv, inv, -dz * inv],
    };
  }
  generateChunk(
    cx: number,
    cz: number,
    includeDetails = true,
    segments = this.config.resolution,
    visualOnly = false,
  ): ChunkData {
    this.regions.get(
      (cx + 0.5) * this.config.chunkSize,
      (cz + 0.5) * this.config.chunkSize,
      false,
    );
    const waterStarted = performance.now(),
      preliminary = riverSurface(
        this,
        cx,
        cz,
        visualOnly
          ? Math.min(segments, this.config.chunkSize / 2)
          : this.config.chunkSize / 2,
      );
    const waterPositions = preliminary.positions;
    this.lastWaterGenerationMs = performance.now() - waterStarted;
    const n =
        !visualOnly && (waterPositions.length || preliminary.hasChannel)
          ? this.config.chunkSize / 2
          : segments,
      size = this.config.chunkSize,
      step = size / n,
      halo = Math.max(1, Math.round(8 / step)),
      stride = n + 1 + halo * 2,
      grid = new Float64Array(stride * stride),
      count = (n + 1) ** 2;
    // A shared 8 m derivative stencil gives identical normals/colors across LOD boundaries.
    for (let z = -halo; z <= n + halo; z++)
      for (let x = -halo; x <= n + halo; x++)
        grid[(z + halo) * stride + x + halo] =
          this.waterField && step === this.waterField.step
            ? this.waterField.vertex(cx * n + x, cz * n + z).height
            : this.height(cx * size + x * step, cz * size + z * step);
    const positions = new Float32Array(count * 3),
      normals = new Float32Array(count * 3),
      grassCoverage = new Float32Array(count),
      colors = new Float32Array(count * 3),
      biomeColor = new Float32Array(count * 3),
      indices = new Uint32Array(n * n * 6);
    for (let iz = 0; iz <= n; iz++)
      for (let ix = 0; ix <= n; ix++) {
        const x = cx * size + ix * step,
          z = cz * size + iz * step,
          g = (iz + halo) * stride + ix + halo,
          h = grid[g],
          dx =
            Math.abs(halo * step - 8) < 1e-6
              ? (grid[g + halo] - grid[g - halo]) / 16
              : (this.height(x + 8, z) - this.height(x - 8, z)) / 16,
          dz =
            Math.abs(halo * step - 8) < 1e-6
              ? (grid[g + halo * stride] - grid[g - halo * stride]) / 16
              : (this.height(x, z + 8) - this.height(x, z - 8)) / 16,
          inv = 1 / Math.hypot(dx, 1, dz),
          i = (iz * (n + 1) + ix) * 3,
          b = this.biomes.sample(
            x,
            z,
            h,
            Math.hypot(dx, dz),
            this.waterField?.sample(x, z),
          );
        positions.set([ix * step, h, iz * step], i);
        normals.set([-dx * inv, inv, -dz * inv], i);
        colors.set(b.color, i);
        grassCoverage[i / 3] = b.grass ?? 0;
        biomeColor.set(biomeColors[b.name], i);
      }
    for (let z = 0; z < n; z++)
      for (let x = 0; x < n; x++) {
        const a = z * (n + 1) + x,
          d = a + n + 1;
        indices.set([a, d, a + 1, a + 1, d, d + 1], (z * n + x) * 6);
      }
    const springs = visualOnly ? [] : riverSprings(this, cx, cz);
    return {
      gridResolution: n,
      grassCoverage: includeDetails ? grassCoverage : undefined,
      positions,
      normals,
      colors,
      biomeColors: biomeColor,
      indices,
      waterPositions,
      waterAttributes: preliminary.attributes,
      ...(this.config.waterVersion === 5 ? { riverSprings: springs } : {}),
      details: includeDetails
        ? generateVegetationV2(this, cx, cz).filter(
            (d) =>
              !springs.some(
                (s) =>
                  Math.hypot(d.x + cx * size - s.x, d.z + cz * size - s.z) <
                  s.width * 0.65 + 2,
              ),
          )
        : [],
    };
  }
}
