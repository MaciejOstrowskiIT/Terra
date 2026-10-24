import { describe, it, expect } from "vitest";
import type { WebGPURenderer } from "three/webgpu";
import { PerformanceProfiler } from "../src/profiling/PerformanceProfiler";
import { RendererDiagnostics } from "../src/profiling/RendererDiagnostics";

describe("renderer initialization diagnostics", () => {
  it("separates uniform uploads from geometry uploads only during detailed capture", () => {
    let time = 0;
    const p = new PerformanceProfiler(() => time);
    p.enabled = p.detailed = true;
    const backend = {
      updateBinding(binding: { buffer: Float32Array }) {
        time += 5;
        return binding.buffer.length;
      },
    };
    const original = backend.updateBinding;
    const d = new RendererDiagnostics(
      { backend } as unknown as WebGPURenderer,
      p,
    );
    d.install();
    expect(backend.updateBinding({ buffer: new Float32Array(16) })).toBe(16);
    expect(p.counters.get("render.uniforms.upload.calls")).toBe(1);
    expect(p.counters.has("render.attributes.upload.calls")).toBe(false);
    expect(d.slow.at(0)).toMatchObject({
      operation: "uniforms.upload",
      bytes: 64,
      duration: 5,
    });
    p.recording = false;
    backend.updateBinding({ buffer: new Float32Array(16) });
    expect(p.counters.get("render.uniforms.upload.calls")).toBe(1);
    d.dispose();
    expect(backend.updateBinding).toBe(original);
  });
  it("attributes actual shader-build work, returns results and restores all methods", () => {
    let time = 0;
    const p = new PerformanceProfiler(() => time);
    p.enabled = p.detailed = true;
    class Builder {
      object = {
        id: 4,
        name: "Oak batch",
        userData: { profileCategory: "Vegetation" },
        geometry: { id: 8 },
      };
      material = { id: 3, type: "NodeMaterial" };
      build() {
        time += 75;
        return 42;
      }
    }
    const backend = {
      createNodeBuilder: () => new Builder(),
      createRenderPipeline() {
        time += 12;
        return "pipeline";
      },
    };
    const renderer = {
      backend,
      _nodes: {
        nodeBuilderCache: new Map(),
        getForRender() {
          const b = backend.createNodeBuilder();
          return b.build();
        },
      },
      _pipelines: { caches: new Map() },
    };
    const build = Builder.prototype.build,
      factory = backend.createNodeBuilder,
      get = renderer._nodes.getForRender,
      pipeline = backend.createRenderPipeline;
    const d = new RendererDiagnostics(renderer as unknown as WebGPURenderer, p);
    d.install();
    p.beginFrame();
    expect(renderer._nodes.getForRender()).toBe(42);
    expect(backend.createRenderPipeline()).toBe("pipeline");
    expect(
      p.zoneStats().find((z) => z.name === "render.nodes.build")?.max,
    ).toBe(75);
    expect(d.slow.at(0)).toMatchObject({
      frame: 1,
      operation: "nodes.build",
      duration: 75,
      object: "Oak batch #4",
      material: "NodeMaterial #3",
      category: "Vegetation",
    });
    expect(JSON.stringify(d.snapshot())).not.toContain("instanceMatrix");
    d.dispose();
    expect(Builder.prototype.build).toBe(build);
    expect(backend.createNodeBuilder).toBe(factory);
    expect(renderer._nodes.getForRender).toBe(get);
    expect(backend.createRenderPipeline).toBe(pipeline);
  });
  it("propagates backend failure, captures timing, and collects nothing while paused", () => {
    let time = 0;
    const p = new PerformanceProfiler(() => time);
    p.enabled = p.detailed = true;
    const backend = {
      createAttribute() {
        time += 20;
        throw new Error("driver failure");
      },
    };
    const d = new RendererDiagnostics(
      { backend } as unknown as WebGPURenderer,
      p,
    );
    d.install();
    expect(() => backend.createAttribute()).toThrow("driver failure");
    expect(
      p.zoneStats().find((z) => z.name === "render.attributes.create")?.max,
    ).toBe(20);
    p.recording = false;
    expect(() => backend.createAttribute()).toThrow("driver failure");
    expect(d.slow.size).toBe(1);
    d.clear();
    expect(d.slow.size).toBe(0);
    d.dispose();
  });
  it("bounds slow records and tolerates unavailable backend internals", () => {
    let time = 0;
    const p = new PerformanceProfiler(() => time);
    p.enabled = p.detailed = true;
    const backend = {
      finishRender() {
        time += 5;
      },
    };
    const d = new RendererDiagnostics(
      { backend } as unknown as WebGPURenderer,
      p,
    );
    d.install();
    for (let i = 0; i < 200; i++) backend.finishRender();
    expect(d.slow.size).toBe(96);
    expect(d.snapshot().nodeBuilderStates).toBeNull();
    d.restore();
    backend.finishRender();
    expect(d.slow.size).toBe(96);
    d.dispose();
  });
});
