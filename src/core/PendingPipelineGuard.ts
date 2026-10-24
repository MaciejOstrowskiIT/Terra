import type { WebGPURenderer } from "three/webgpu";
import { profiler } from "../profiling/PerformanceProfiler";

interface RenderObject {
  pipeline: object;
}
/** Narrow Three r180 backend adapter; no node_modules modifications. */
export interface PipelineBackend {
  isWebGPUBackend?: boolean;
  createRenderPipeline(
    object: RenderObject,
    promises: Promise<unknown>[] | null,
  ): void;
  draw(object: RenderObject, info: unknown): void;
  get(pipeline: object): { pipeline?: unknown };
}
const installed = new WeakSet<object>();

/** r180 caches a pipeline before createRenderPipelineAsync resolves. Another
 * visible mesh can reuse it while the mesh being compiled is hidden. Defer only
 * these draws, never the game loop, until the native pipeline is available.
 */
export function guardPendingPipelines(backend: PipelineBackend): void {
  if (!backend.isWebGPUBackend || installed.has(backend)) return;
  installed.add(backend);
  const pending = new WeakSet<object>();
  const create = backend.createRenderPipeline;
  const draw = backend.draw;
  backend.createRenderPipeline = function (object, promises): void {
    const start = promises?.length ?? 0;
    create.call(this, object, promises);
    if (!promises || promises.length === start) return;
    const pipeline = object.pipeline;
    pending.add(pipeline);
    // Keep rejections on Three's original compile promise; this observer must
    // not introduce another unhandled rejection.
    void Promise.all(promises.slice(start)).then(
      () => pending.delete(pipeline),
      () => pending.delete(pipeline),
    );
  };
  backend.draw = function (object, info): void {
    if (pending.has(object.pipeline) && !this.get(object.pipeline).pipeline) {
      profiler.count("render.pipelineDeferredDraws");
      return;
    }
    draw.call(this, object, info);
  };
}

export function installPendingPipelineGuard(renderer: WebGPURenderer): void {
  // Backend declarations omit these methods; their r180 implementations are
  // checked by the focused regression test and native browser smoke check.
  guardPendingPipelines(renderer.backend as unknown as PipelineBackend);
}
