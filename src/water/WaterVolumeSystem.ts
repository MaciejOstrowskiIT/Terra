import type { TerrainGenerator } from "../world/TerrainGenerator";
import { ContinentalGenerator } from "../world/ContinentalGenerator";
import type { HydroSample } from "../world/RiverHydrology";
import { profiler } from "../profiling/PerformanceProfiler";
export interface WaterSample {
  isInside: boolean;
  surfaceHeight: number;
  bottomHeight: number;
  depth: number;
  flowVelocity: { x: number; y: number; z: number };
  waterType: "river" | "lake" | "ocean" | "cave";
  id: string;
}
export class WaterVolumeSystem {
  queries = 0;
  underground: (
    x: number,
    y: number,
    z: number,
  ) => { water: number; floor: number } | null = () => null;
  constructor(private terrain: () => TerrainGenerator) {}
  query(x: number, y: number, z: number): WaterSample {
    this.queries++;
    profiler.setCounter("water.queries", this.queries);
    const t = this.terrain(),
      cave = this.underground(x, y, z),
      p =
        t.implementation instanceof ContinentalGenerator
          ? (t.implementation.waterPoint(x, z) as HydroSample)
          : null;
    const surface = cave
        ? cave.water
        : p
          ? p.shore <= 0
            ? Math.max(t.config.seaLevel, p.level)
            : t.config.seaLevel
          : t.waterLevel(x, z),
      bottom = cave ? cave.floor : (p?.height ?? t.height(x, z)),
      depth = Math.max(0, surface - bottom);
    const valid = Number.isFinite(surface) && depth > 0.025;
    return {
      isInside: valid && y <= surface && y >= bottom - 0.1,
      surfaceHeight: valid ? surface : -Infinity,
      bottomHeight: bottom,
      depth: valid ? depth : 0,
      flowVelocity: {
        x: cave ? 0 : (p?.flowX ?? 0),
        y: 0,
        z: cave ? 0 : (p?.flowZ ?? 0),
      },
      waterType: cave
        ? "cave"
        : surface <= t.config.seaLevel + 0.01
          ? "ocean"
          : p?.river
            ? "river"
            : "lake",
      id: cave ? "cave-pool" : (p?.id ?? "legacy-water"),
    };
  }
  beginFrame(): void {
    this.queries = 0;
  }
}
