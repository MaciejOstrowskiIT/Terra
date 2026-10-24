import { afterEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ options: [] as Record<string, unknown>[] }));
vi.mock("three/webgpu", () => ({
  ACESFilmicToneMapping: 4,
  WebGPURenderer: class {
    backend = { isWebGPUBackend: false };
    info = { autoReset: true };
    toneMapping = 0;
    toneMappingExposure = 1;
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    init = vi.fn(async () => {});
    constructor(options: Record<string, unknown>) {
      state.options.push(options);
    }
  },
}));
import { createRenderer } from "../src/core/Renderer";
afterEach(() => {
  state.options.length = 0;
  vi.unstubAllGlobals();
});
it.each(["", "?renderer=webgl"])(
  "uses coherent high-precision scene depth with backend selection %s",
  async (search) => {
    vi.stubGlobal("location", { search });
    vi.stubGlobal("devicePixelRatio", 2);
    vi.stubGlobal("innerWidth", 1920);
    vi.stubGlobal("innerHeight", 1080);
    const canvas = {} as HTMLCanvasElement;
    const renderer = await createRenderer(canvas);
    expect(state.options).toEqual([
      {
        canvas,
        antialias: true,
        logarithmicDepthBuffer: true,
        forceWebGL: search !== "",
      },
    ]);
    expect(renderer.setPixelRatio).toHaveBeenCalledWith(1.7);
    expect(renderer.setSize).toHaveBeenCalledWith(1920, 1080);
    expect(renderer.init).toHaveBeenCalledOnce();
    expect(renderer.info.autoReset).toBe(false);
  },
);
