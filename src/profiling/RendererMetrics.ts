import type { WebGPURenderer } from "three/webgpu";
export interface RenderMetrics {
  backend: string;
  draws: number;
  triangles: number;
  renderCalls: number;
  computeCalls: number;
  geometries: number;
  textures: number;
  pixelRatio: number;
  width: number;
  height: number;
  shadows: boolean;
  gpu: number | null;
  gpuFrame: number | null;
  gpuReason: string;
}
interface BackendProbe {
  isWebGPUBackend?: boolean;
  isWebGLBackend?: boolean;
  trackTimestamp: boolean;
  device?: { features: { has: (feature: string) => boolean } };
  disjoint?: unknown;
  defaultRenderPassdescriptor?: { timestampWrites?: unknown } | null;
}
/** Three r180 common Info API, not WebGLRenderer.info.render.calls. */
export class RendererMetricsCollector {
  private pending = false;
  private sampled = false;
  private lastSample = -Infinity;
  private epoch = 0;
  private dead = false;
  private pendingFrame = 0;
  gpu: number | null = null;
  gpuFrame: number | null = null;
  reason = "Profiling GPU timers is disabled";
  private backend: BackendProbe;
  private current: RenderMetrics = {
    backend: "Unknown",
    draws: 0,
    triangles: 0,
    renderCalls: 0,
    computeCalls: 0,
    geometries: 0,
    textures: 0,
    pixelRatio: 1,
    width: 0,
    height: 0,
    shadows: false,
    gpu: null,
    gpuFrame: null,
    gpuReason: "",
  };
  constructor(private renderer: WebGPURenderer) {
    this.backend = renderer.backend as unknown as BackendProbe;
  }
  get supported(): boolean {
    return this.backend.isWebGPUBackend
      ? this.backend.device?.features.has("timestamp-query") === true
      : !!this.backend.disjoint;
  }
  private stopTracking(): void {
    this.backend.trackTimestamp = false;
    // r180 caches the default canvas descriptor. Merely clearing trackTimestamp
    // leaves timestampWrites attached and would keep timing subsequent frames.
    if (
      this.backend.isWebGPUBackend &&
      this.backend.defaultRenderPassdescriptor
    )
      delete this.backend.defaultRenderPassdescriptor.timestampWrites;
  }
  beforeRender(now: number, enabled: boolean, frame: number): void {
    this.sampled = false;
    if (!enabled) {
      this.epoch++;
      this.stopTracking();
      this.gpu = null;
      this.gpuFrame = null;
      this.reason = "GPU timers disabled outside detailed profiling";
      return;
    }
    if (!this.supported) {
      this.reason =
        "Backend/device does not expose timestamp-query or EXT_disjoint_timer_query_webgl2";
      return;
    }
    if (!this.pending && now - this.lastSample >= 250) {
      this.sampled = true;
      this.lastSample = now;
      this.backend.trackTimestamp = true;
      this.pendingFrame = frame;
      this.reason =
        "Sampled GPU render-pass sum, asynchronous (4 Hz); not CPU submission time";
    }
  }
  afterRender(): void {
    if (!this.sampled || this.dead) {
      this.stopTracking();
      return;
    }
    this.sampled = false;
    this.pending = true;
    const epoch = this.epoch,
      frame = this.pendingFrame;
    const promise = this.renderer.resolveTimestampsAsync("render");
    this.stopTracking();
    void promise
      .then((value) => {
        if (this.dead || epoch !== this.epoch) return;
        this.gpu =
          typeof value === "number" && Number.isFinite(value) && value >= 0
            ? value
            : null;
        this.gpuFrame = frame;
        if (this.gpu === null)
          this.reason = "Timestamp query returned no valid duration";
      })
      .catch((error) => {
        if (!this.dead) {
          this.gpu = null;
          this.reason = `Timestamp readback unavailable: ${String(error)}`;
        }
      })
      .finally(() => {
        this.pending = false;
      });
  }
  snapshot(): RenderMetrics {
    const { info, domElement } = this.renderer;
    const out = this.current;
    out.backend = this.backend.isWebGPUBackend
      ? "WebGPU"
      : this.backend.isWebGLBackend
        ? "WebGL 2"
        : "Unknown backend";
    out.draws = info.render.drawCalls;
    out.triangles = info.render.triangles;
    out.renderCalls = info.render.frameCalls;
    out.computeCalls = info.compute.frameCalls;
    out.geometries = info.memory.geometries;
    out.textures = info.memory.textures;
    out.pixelRatio = this.renderer.getPixelRatio();
    out.width = domElement.width;
    out.height = domElement.height;
    out.shadows = this.renderer.shadowMap.enabled;
    out.gpu = this.gpu;
    out.gpuFrame = this.gpuFrame;
    out.gpuReason = this.reason;
    return out;
  }
  dispose(): void {
    this.dead = true;
    this.epoch++;
    this.stopTracking();
  }
}
