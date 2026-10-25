import * as THREE from "three/webgpu";
import type GUI from "lil-gui";
import type { World } from "../world/World";
import { ContinentalGenerator } from "../world/ContinentalGenerator";
import { estimateWorldBuffers } from "./exploration/WorldMemoryMetrics";
import { RiverDebugOverlay } from "./exploration/RiverDebugOverlay";
import { WorldAtlas } from "./exploration/WorldAtlas.tsx";

export class WorldExplorationView {
  private state = {
    generator: "",
    biome: "",
    region: "",
    temperature: 0,
    moisture: 0,
    elevation: 0,
    chunks: 0,
    generationMs: 0,
    queue: 0,
    buffersMiB: 0,
    regions: 0,
  };
  private elapsed = 1;
  private readonly overlay: RiverDebugOverlay;
  private readonly atlas: WorldAtlas;
  constructor(private world: World, private camera: THREE.Camera, gui: GUI) {
    this.overlay = new RiverDebugOverlay(world);
    this.atlas = new WorldAtlas(world, camera);
    const folder = gui.addFolder("World exploration");
    for (const [key, label] of [
      ["generator", "Generator version"],
      ["biome", "Current biome"],
      ["region", "Macroregion"],
      ["temperature", "Climate temperature °C"],
      ["moisture", "Moisture 0–1"],
      ["elevation", "Terrain elevation m"],
      ["chunks", "Active chunks"],
      ["generationMs", "Last worker generation ms"],
      ["queue", "Worker queue"],
      ["buffersMiB", "Mesh buffers estimate MiB"],
      ["regions", "Cached macroregions"],
    ] as const)
      folder.add(this.state, key).name(label).listen().disable();
    folder
      .add(world.config, "riverView")
      .name("River network")
      .onChange(() => (this.overlay.invalidate()));
    folder
      .add(world.config, "biomeView")
      .name("Biome colors")
      .onChange(() => world.applyAppearance());
    folder
      .add(world.config, "lodView")
      .name("Chunk LOD colors")
      .onChange(() => world.applyAppearance());
    folder
      .add(world.config, "wireframe")
      .name("Terrain wireframe")
      .onChange(() => world.applyAppearance());
    const preview = { span: 6000, open: () => this.atlas.openMap() };
    folder
      .add(preview, "span", [3000, 6000, 12000])
      .name("Map span m")
      .onChange((span: number) => {
        this.atlas.setSpan(span);
      });
    folder.add(preview, "open").name("Open overhead biome map");
    folder.close();
  }
  update(dt: number): void {
    this.elapsed += dt;
    if (this.elapsed < 0.5) return;
    this.elapsed = 0;
    const p = this.camera.position,
      t = this.world.generator,
      s = t.surface(p.x, p.z),
      b = t.biomes.sample(p.x, p.z, s.height, s.slope),
      region = t.region(p.x, p.z, false),
      impl = t.implementation;
    Object.assign(this.state, {
      generator: `v${t.version}${t.version === 1 ? " · legacy" : ""}`,
      biome: b.name,
      region: region?.name ?? "Legacy / no macroregions",
      temperature: Number(((b.temperature ?? 0.5) * 48 - 8).toFixed(1)),
      moisture: Number((b.moisture ?? 0).toFixed(2)),
      elevation: Number(s.height.toFixed(1)),
      chunks: this.world.chunks.loadedCount,
      generationMs: Number(this.world.chunks.generationMs.toFixed(1)),
      queue: this.world.chunks.queued,
      buffersMiB: Number((estimateWorldBuffers(this.world) / 1048576).toFixed(1)),
      regions: impl instanceof ContinentalGenerator ? impl.regions.count : 0,
    });
    const seedKey = `${t.config.seed}:v${t.version}`;
    this.atlas.checkSeed(seedKey);
    this.overlay.update(p, region, impl, seedKey);
  }
  dispose(): void {
    this.atlas.dispose();
    this.overlay.dispose();
  }
}
