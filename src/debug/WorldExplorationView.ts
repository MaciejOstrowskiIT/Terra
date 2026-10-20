import * as THREE from "three/webgpu";
import type GUI from "lil-gui";
import type { World } from "../world/World";
import { ContinentalGenerator } from "../world/ContinentalGenerator";
/** Development-only diagnostics; large map sampling runs in its own cancellable worker. */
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
  private key = "";
  private mapKey = "";
  private lineGeometry = new THREE.BufferGeometry();
  private lineMaterial = new THREE.LineBasicNodeMaterial({
    color: "#82d2e0",
    depthTest: false,
  });
  private lines = new THREE.LineSegments(this.lineGeometry, this.lineMaterial);
  private map = document.createElement("section");
  private worker: Worker | null = null;
  private mapSpan = 6000;
  private alive = true;
  private abort = new AbortController();
  constructor(
    private world: World,
    private camera: THREE.Camera,
    gui: GUI,
  ) {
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
      .onChange(() => (this.key = ""));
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
    const preview = { span: 6000, open: () => this.openMap() };
    folder
      .add(preview, "span", [3000, 6000, 12000])
      .name("Map span m")
      .onChange((span: number) => {
        this.mapSpan = span;
      });
    folder.add(preview, "open").name("Open overhead biome map");
    folder.close();
    this.lines.visible = false;
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 50;
    world.scene.add(this.lines);
    this.map.id = "world-exploration-map";
    this.map.hidden = true;
    this.map.innerHTML =
      '<header><div><strong>World atlas</strong><span></span></div><button type="button" aria-label="Close world atlas">×</button></header><canvas width="128" height="128" aria-label="Overhead biome and water preview"></canvas><p>North ↑ · Colors show biomes; blue shows water. Center marks the preview position.</p><small></small>';
    document.body.append(this.map);
    this.map
      .querySelector("button")!
      .addEventListener("click", () => this.closeMap(), {
        signal: this.abort.signal,
      });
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
      buffersMiB: Number((this.bufferEstimate() / 1048576).toFixed(1)),
      regions: impl instanceof ContinentalGenerator ? impl.regions.count : 0,
    });
    const seedKey = `${t.config.seed}:v${t.version}`;
    if (this.mapKey && this.mapKey !== seedKey) this.closeMap();
    const key = `${seedKey}:${region?.id}:${this.world.config.riverView}`;
    this.lines.visible = Boolean(this.world.config.riverView && region);
    if (key === this.key) return;
    this.key = key;
    const points: number[] = [];
    if (this.lines.visible && impl instanceof ContinentalGenerator) {
      const r = impl.regions.get(p.x, p.z);
      for (const edge of r.edges)
        points.push(
          edge.ax,
          edge.ah + 0.4,
          edge.az,
          edge.bx,
          edge.bh + 0.4,
          edge.bz,
        );
      for (const lake of r.waterBodies)
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2,
            b = ((i + 1) / 24) * Math.PI * 2;
          points.push(
            lake.x + Math.cos(a) * lake.rx,
            lake.level + 0.4,
            lake.z + Math.sin(a) * lake.rz,
            lake.x + Math.cos(b) * lake.rx,
            lake.level + 0.4,
            lake.z + Math.sin(b) * lake.rz,
          );
        }
    }
    this.lineGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(points, 3),
    );
  }
  private bufferEstimate(): number {
    const buffers = new Set<ArrayBufferLike>();
    let size = 0;
    const add = (array: ArrayBufferView) => {
      if (!buffers.has(array.buffer)) {
        buffers.add(array.buffer);
        size += array.buffer.byteLength;
      }
    };
    const visit = (object: THREE.Object3D) => {
      if (object instanceof THREE.Mesh) {
        for (const attribute of Object.values(
          object.geometry.attributes,
        ) as THREE.BufferAttribute[])
          if ("array" in attribute) add(attribute.array);
        if (object.geometry.index) add(object.geometry.index.array);
        if (object instanceof THREE.InstancedMesh) {
          add(object.instanceMatrix.array);
          if (object.instanceColor) add(object.instanceColor.array);
        }
      }
    };
    for (const chunk of this.world.chunks.chunks.values()) {
      chunk.group.traverse(visit);
      add(chunk.data.positions);
      add(chunk.data.normals);
      add(chunk.data.colors);
      add(chunk.data.indices);
    }
    for (const chunk of this.world.chunks.distantChunks.values())
      chunk.mesh.traverse(visit);
    return size;
  }
  private openMap(): void {
    this.closeMap();
    this.map.hidden = false;
    this.mapKey = `${this.world.config.seed}:v${this.world.generator.version}`;
    this.map.querySelector("header span")!.textContent =
      `${this.world.config.seed} · v${this.world.generator.version} · ${this.mapSpan / 1000} km`;
    this.map.querySelector("small")!.textContent =
      "Generating atlas in a worker…";
    const centerX = this.camera.position.x,
      centerZ = this.camera.position.z;
    const worker = (this.worker = new Worker(
      new URL("../workers/world-preview.worker.ts", import.meta.url),
      { type: "module" },
    ));
    worker.onmessage = (
      event: MessageEvent<{
        size: number;
        pixels: Uint8ClampedArray;
        error?: string;
      }>,
    ) => {
      if (this.worker !== worker || !this.alive) return;
      const result = event.data;
      if (result.error) {
        this.map.querySelector("small")!.textContent = result.error;
      } else {
        const canvas = this.map.querySelector("canvas")!,
          ctx = canvas.getContext("2d")!;
        canvas.width = result.size;
        canvas.height = result.size;
        ctx.putImageData(
          new ImageData(
            new Uint8ClampedArray(result.pixels),
            result.size,
            result.size,
          ),
          0,
          0,
        );
        ctx.strokeStyle = "#fff1b6";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(60, 64);
        ctx.lineTo(68, 64);
        ctx.moveTo(64, 60);
        ctx.lineTo(64, 68);
        ctx.stroke();
        this.map.querySelector("small")!.textContent =
          `Preview center: ${Math.round(centerX)}, ${Math.round(centerZ)} · generation v${this.world.generator.version}`;
      }
      worker.terminate();
      this.worker = null;
    };
    worker.onerror = () => {
      this.map.querySelector("small")!.textContent = "Map worker unavailable.";
      worker.terminate();
      this.worker = null;
    };
    worker.postMessage({
      config: { ...this.world.config },
      x: centerX,
      z: centerZ,
      span: this.mapSpan,
    });
  }
  private closeMap(): void {
    this.worker?.terminate();
    this.worker = null;
    this.map.hidden = true;
    this.mapKey = "";
  }
  dispose(): void {
    this.alive = false;
    this.closeMap();
    this.abort.abort();
    this.map.remove();
    this.lines.removeFromParent();
    this.lineGeometry.dispose();
    this.lineMaterial.dispose();
  }
}
