import { GrassWorld } from "./GrassWorld";
import { GrassStudyRenderer } from "./GrassStudyRenderer";
import * as THREE from "three/webgpu";
import { ChunkManager } from "./ChunkManager";
import { DistantTerrain } from "./DistantTerrain";
import { TerrainGenerator } from "./TerrainGenerator";
import { Water } from "./Water";
import { Sky } from "./Sky";
import { SceneFog } from "./SceneFog";
import { TerrainSeams } from "./TerrainSeams";
import { StreamingBudget } from "../core/StreamingBudget";
import { profiler } from "../profiling/PerformanceProfiler";
import type { WorldConfig } from "./types";

export class World {
  readonly grass: GrassWorld;
  grassStudy?: GrassStudyRenderer;
  private waterMetricsAt = 0;
  caveTemperature = 10;
  underground = 0;
  private caveFogColor = new THREE.Color("#101b22");
  atmosphere: {
    cloud: number;
    fog: number;
    humidity: number;
    flash: number;
  } | null = null;
  readonly fog: SceneFog;
  readonly chunks: ChunkManager;
  readonly distant: DistantTerrain;
  readonly seams: TerrainSeams;
  readonly streaming = new StreamingBudget(3);
  private nearCoverage = new Set<string>();
  private coverageRevision = -1;
  private coverage: string[] = [];
  generator: TerrainGenerator;
  private water: Water;
  private sky: Sky;
  constructor(
    readonly scene: THREE.Scene,
    readonly config: WorldConfig,
  ) {
    this.fog = new SceneFog(scene);
    this.generator = new TerrainGenerator(config);
    this.chunks = new ChunkManager(scene, config);
    this.chunks.streamingBudget = this.streaming;
    this.grass = new GrassWorld(scene, config, this.chunks, this.streaming);
    this.distant = new DistantTerrain(scene, config);
    this.distant.streamingBudget = this.streaming;
    this.seams = new TerrainSeams(
      scene,
      this.chunks.material,
      config.chunkSize,
    );
    this.chunks.previousTerrain = (x, z) => this.distant.transitionData(x, z);
    this.water = new Water(scene);
    this.sky = new Sky(scene);
    this.applyAppearance();
    this.resetGrassStudy();
  }
  private resetGrassStudy(): void {
    this.grassStudy?.dispose();
    this.grassStudy =
      this.config.seed === "blankgrass"
        ? new GrassStudyRenderer(
            this.scene,
            this.config.seaLevel + 8,
            this.chunks.detailResources.vegetation.decorations.grass,
          )
        : undefined;
  }
  regenerate(): void {
    this.grass.reset();
    this.generator = new TerrainGenerator(this.config);
    this.chunks.reset();
    this.distant.reset();
    this.applyAppearance();
    this.resetGrassStudy();
  }
  applyAppearance(): void {
    this.chunks.applyAppearance();
    this.distant.applyAppearance();
    const distance = this.config.chunkSize * this.config.renderDistance;
    if (this.config.fog)
      this.fog.surface("#dbe6dd", distance * 0.62, distance * 0.96);
    else this.fog.disable();
  }
  update(camera: THREE.Camera, hour = 9, frameStarted = false): void {
    this.streaming.loading = this.chunks.startupLoading;
    if (!frameStarted) this.streaming.beginFrame();
    this.chunks.setView(camera);
    this.chunks.update(camera.position);
    this.grass.update(camera, this.underground < 0.05);
    if (this.coverageRevision !== this.chunks.revision) {
      this.coverageRevision = this.chunks.revision;
      this.coverage.length = 0;
      this.nearCoverage.clear();
      for (const key of this.chunks.chunks.keys()) {
        this.coverage.push(key);
        this.nearCoverage.add(key);
      }
      for (const key of this.chunks.distantChunks.keys())
        this.coverage.push(key);
      this.distant.vegetation.setNearCoverage(this.nearCoverage);
    }
    this.distant.update(camera.position, this.coverage, this.coverageRevision);
    const seamStart = performance.now();
    this.seams.update(this.chunks, this.distant);
    this.streaming.charge(seamStart);
    this.streaming.report();
    this.distant.vegetation.update(
      camera.position,
      performance.now(),
      this.distant.queued > 0 || this.chunks.queued > 0,
    );
    this.water.update(camera, this.config.seaLevel);
    this.sky.update(camera, hour, this.atmosphere, this.underground);
    const surfaceWater = this.underground < 0.01;
    this.water.mesh.visible = surfaceWater;
    for (const chunk of this.chunks.chunks.values())
      chunk.surfaceWaterVisible(surfaceWater);
    for (const chunk of this.chunks.distantChunks.values())
      for (const mesh of chunk.mesh.children) mesh.visible = surfaceWater;
    const a = this.atmosphere,
      distance = this.config.chunkSize * this.config.renderDistance;
    if (performance.now() - this.waterMetricsAt > 1000) {
      this.waterMetricsAt = performance.now();
      for (const [prefix, pool] of [
        ["vegetation.pool", this.chunks.detailResources.batches],
        ["forest.pool", this.distant.vegetation.batches],
      ] as const)
        for (const [key, value] of Object.entries(pool.stats))
          profiler.setCounter(`${prefix}.${key}`, value);
      let meshes = 0,
        triangles = 0;
      for (const c of [
        ...this.chunks.chunks.values(),
        ...this.chunks.distantChunks.values(),
      ]) {
        const positions = c.data.waterPositions;
        if (positions?.length) {
          meshes++;
          triangles += positions.length / 9;
        }
        const springFlows = (c.data.riverSprings ?? []).filter(
          (s) => s.flowPositions.length > 0,
        );
        if (springFlows.length) {
          meshes++;
          triangles += springFlows.reduce(
            (n, s) => n + s.flowPositions.length / 9,
            0,
          );
        }
      }
      profiler.setCounter("water.meshes", meshes + 1);
      profiler.setCounter("water.triangles", triangles + 2);
      profiler.setCounter("water.drawCalls", surfaceWater ? meshes + 1 : 0);
      profiler.setCounter("water.visibleFish", 0);
    }
    const fog = this.fog.value;
    if (this.config.fog || (a && a.fog > 0.08)) {
      const dawn = Math.max(0, Math.cos(((hour - 6) * Math.PI) / 12)),
        mist = a
          ? Math.min(
              0.9,
              a.fog +
                a.humidity *
                  dawn *
                  0.1 *
                  Math.exp(
                    -Math.max(0, camera.position.y - this.config.seaLevel) /
                      180,
                  ),
            )
          : 0,
        far = Math.max(55, distance * 0.96 * (1 - mist * 0.9));
      this.fog.surface(
        this.sky.horizon,
        Math.max(8, far * (0.64 - mist * 0.5)),
        far,
      );
    } else {
      this.fog.disable();
      fog.color.copy(this.sky.horizon);
    }
    if (this.underground > 0) {
      fog.color.lerp(this.caveFogColor, this.underground);
      fog.near = 5;
      fog.far = 180 - this.underground * 65;
    }
  }
  dispose(): void {
    this.grassStudy?.dispose();
    this.seams.dispose();
    this.chunks.dispose();
    this.distant.dispose();
    this.water.dispose();
    this.sky.dispose();
  }
}
