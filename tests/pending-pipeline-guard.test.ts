import { describe, expect, it, vi } from "vitest";
import {
  guardPendingPipelines,
  type PipelineBackend,
} from "../src/core/PendingPipelineGuard";

function fixture() {
  const data = new WeakMap<object, { pipeline?: object }>();
  let finish!: () => void;
  const draw = vi.fn((object: { pipeline: object }) => {
    if (!data.get(object.pipeline)?.pipeline)
      throw new TypeError("Not a GPURenderPipeline");
  });
  const backend: PipelineBackend = {
    isWebGPUBackend: true,
    get: (pipeline) => data.get(pipeline) ?? {},
    draw,
    createRenderPipeline(object, promises) {
      if (promises) {
        promises.push(
          new Promise<void>((resolve) => {
            finish = () => {
              data.set(object.pipeline, { pipeline: {} });
              resolve();
            };
          }),
        );
      } else data.set(object.pipeline, { pipeline: {} });
    },
  };
  return { backend, draw, finish: () => finish() };
}

describe("pending native pipeline guard", () => {
  it("defers another mesh sharing an unfinished compiled pipeline, then resumes it", async () => {
    const f = fixture(),
      source = { pipeline: {} },
      visible = { pipeline: source.pipeline };
    guardPendingPipelines(f.backend);
    const promises: Promise<unknown>[] = [];
    f.backend.createRenderPipeline(source, promises);
    expect(() => f.backend.draw(visible, {})).not.toThrow();
    expect(f.draw).not.toHaveBeenCalled();
    // Unrelated ready objects render while compilation continues.
    const ready = { pipeline: {} };
    f.backend.createRenderPipeline(ready, null);
    f.backend.draw(ready, {});
    expect(f.draw).toHaveBeenCalledTimes(1);
    f.finish();
    await Promise.all(promises);
    f.backend.draw(visible, {});
    expect(f.draw).toHaveBeenCalledTimes(2);
  });

  it("does not mask unrelated renderer failures or install twice", () => {
    const f = fixture();
    guardPendingPipelines(f.backend);
    const draw = f.backend.draw;
    guardPendingPipelines(f.backend);
    expect(f.backend.draw).toBe(draw);
    expect(() => f.backend.draw({ pipeline: {} }, {})).toThrow(
      "Not a GPURenderPipeline",
    );
  });

  it("leaves WebGL backends untouched", () => {
    const f = fixture();
    f.backend.isWebGPUBackend = false;
    guardPendingPipelines(f.backend);
    expect(f.backend.draw).toBe(f.draw);
  });
});
