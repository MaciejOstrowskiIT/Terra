import type * as THREE from "three/webgpu";
import type { World } from "../../world/World";

export class WorldAtlas {
  private map = document.createElement("section");
  private worker: Worker | null = null;
  private mapSpan = 6000;
  private alive = true;
  private abort = new AbortController();
  get mapKey(): string { return this._mapKey; }
  private _mapKey = "";
  constructor(private world: World, private camera: THREE.Camera) {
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
  setSpan(span: number): void { this.mapSpan = span; }
  checkSeed(seedKey: string): void { if (this._mapKey && this._mapKey !== seedKey) this.closeMap(); }
  openMap(): void {
    this.closeMap();
    this.map.hidden = false;
    this._mapKey = `${this.world.config.seed}:v${this.world.generator.version}`;
    this.map.querySelector("header span")!.textContent =
      `${this.world.config.seed} · v${this.world.generator.version} · ${this.mapSpan / 1000} km`;
    this.map.querySelector("small")!.textContent =
      "Generating atlas in a worker…";
    const centerX = this.camera.position.x,
      centerZ = this.camera.position.z;
    const worker = (this.worker = new Worker(
      new URL("../../workers/world-preview.worker.ts", import.meta.url),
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
  closeMap(): void {
    this.worker?.terminate();
    this.worker = null;
    this.map.hidden = true;
    this._mapKey = "";
  }
  dispose(): void {
    this.alive = false;
    this.closeMap();
    this.abort.abort();
    this.map.remove();
  }
}
