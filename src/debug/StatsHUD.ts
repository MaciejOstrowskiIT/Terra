import * as THREE from "three/webgpu";
import type { World } from "../world/World";
import type { CameraController } from "../core/CameraController";
import type { FrameMetrics } from "./FrameMetrics";

export class StatsHUD {
  private elapsed = 0;
  private frames = 0;
  private fps = 0;
  private lastUpdate = 0;
  update(
    dt: number,
    camera: THREE.Camera,
    renderer: THREE.WebGPURenderer,
    world: World,
    controls: CameraController,
    metrics: FrameMetrics,
  ): void {
    this.elapsed += dt;
    this.frames++;
    this.lastUpdate += dt;
    if (this.elapsed > 0.7) {
      this.fps = Math.round(this.frames / this.elapsed);
      this.frames = 0;
      this.elapsed = 0;
    }
    if (this.lastUpdate < 0.25) return;
    this.lastUpdate = 0;
    const p = camera.position,
      c = world.config,
      surface = world.generator.surface(p.x, p.z);
    const biome = world.generator.biomes.sample(
      p.x,
      p.z,
      surface.height,
      surface.slope,
    ).name;
    const set = (id: string, value: string) => {
      const e = document.getElementById(id);
      if (e) e.textContent = value;
    };
    set("fps", String(this.fps));
    const performanceStats = metrics.snapshot();
    const frameStats = document.getElementById("frame-stats");
    if (frameStats) {
      frameStats.textContent = `P95 ${performanceStats.p95.toFixed(1)} ms · MAX ${performanceStats.max.toFixed(0)} ms · >50 ms: ${performanceStats.hitches}`;
      frameStats.dataset.metrics = JSON.stringify(performanceStats);
    }
    set(
      "coordinates",
      `${p.x.toFixed(0)} / ${p.y.toFixed(0)} / ${p.z.toFixed(0)}`,
    );
    set(
      "chunk-coordinates",
      `${Math.floor(p.x / c.chunkSize)}, ${Math.floor(p.z / c.chunkSize)}`,
    );
    set(
      "loaded",
      `${world.chunks.loadedCount} chunks + ${world.distant.patches.size} horizon`,
    );
    set("biome", biome);
    set("speed", `${controls.speed.toFixed(0)} m/s`);
    set(
      "triangles",
      Intl.NumberFormat("en", { notation: "compact" }).format(
        renderer.info.render.triangles,
      ),
    );
    set("draw-calls", String(renderer.info.render.drawCalls));
    set(
      "stream-status",
      world.chunks.lastError || world.distant.error
        ? "Worker error"
        : world.chunks.queued + world.distant.queued
          ? `Streaming · ${world.chunks.queued + world.distant.queued} queued`
          : "All chunks loaded",
    );
    set(
      "status-detail",
      world.chunks.lastError ||
        world.distant.error ||
        `${world.chunks.chunks.size} detailed · ${world.chunks.distantChunks.size} middle · ${world.distant.patches.size} horizon · ${world.distant.vegetation.stats.clusters} forest clusters (${Math.round(world.distant.vegetation.stats.quality * 100)}%) · ${Math.round(c.renderDistance * c.chunkSize)} m · gen ${world.chunks.generationMs.toFixed(1)} / ${world.distant.generationMs.toFixed(1)} ms`,
    );
    document
      .querySelector(".status-dot")
      ?.classList.toggle("busy", world.chunks.queued > 0);
    const heading = new THREE.Euler().setFromQuaternion(
      camera.quaternion,
      "YXZ",
    ).y;
    document.getElementById("compass-marker")!.style.transform =
      `rotate(${heading}rad)`;
  }
}
