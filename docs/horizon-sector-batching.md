# Distant terrain sector batching

Distant terrain now combines four adjacent horizon patches (2×2) into one static sector mesh. It preserves the worker generator, sampled heights, normals, biome colors, skirts, streaming birth times and render distance. Near terrain, vegetation, physics and authoritative simulation are unchanged.

`src/world/DistantTerrainBatches.ts` owns sector buffers and borrows the original patch meshes as CPU sources. `DistantTerrain.ts` registers worker results, invalidates masks and removes retired sources. Existing masks determine the sector indices, including openings occupied by detailed terrain. Only dirty sectors update; vertex uploads occur on attachment, index uploads on mask changes. Empty sectors dispose their geometry. Frustum culling operates per sector.

Profiler counters: `horizon.sectors`, `horizon.batchBytes`, `horizon.batchUpdateMs`. There are no new player controls. The internal `setEnabled()` switch exists for A/B measurement and swaps representations without drawing both.

## Measured comparison

Run `npm run dev`, then open `/scripts/horizon-sector-bench.html` (or append `?renderer=webgl`). This uses the actual World, seed `benek1`, position −196/49/−833, generator 2, water 5, render distance 32, detail distance 4, 1920×1080, DPR 1, adaptive quality disabled. It alternates the original and batched representation twice with 64 warm-up and 256 measured submissions per phase. Camera sweep uses identical yaw samples. GPU completion waits and hardware timestamp readback occur outside the CPU submission timing.

These are task-driven renderer submissions in the local in-app browser, **not game FPS, full gameplay frame time or a guarantee for other hardware**. Full gameplay physics and UI are excluded. Raw results: [WebGPU](horizon-sector-webgpu.json), [WebGL](horizon-sector-webgl.json).

| WebGPU metric | Original | Batched |
| --- | ---: | ---: |
| Loaded horizon meshes/sectors | 82 | 24 |
| Whole-scene draw calls, fixed view | 146 | 131 |
| Whole-scene triangles, fixed view | 521,825 | 551,137 |
| Mean CPU submission, fixed view | 1.139 ms | 1.082 ms |
| Mean CPU submission, camera sweep | 1.746 ms | 1.446 ms |
| Mean GPU render pass, fixed view | 0.291 ms | 0.293 ms |
| Mean GPU render pass, camera sweep | 0.313 ms | 0.328 ms |

CPU timings are noisy: individual repetitions sometimes regress. The combined CPU benefit is about 5% stationary and 17% during the sweep; only the draw-call reduction is structural. GPU query resolution is approximately 0.065536 ms, with retained outliers; these small GPU differences do not establish a meaningful improvement or regression. WebGL rendered successfully with the same draw counts; its GPU samples were too sparse for comparison.

Pixel comparison at frozen shader time (640×360) differed by at most 1/255 in 33 of 921,600 channels on WebGPU and 29 on WebGL. This is consistent with numeric differences from sector-local coordinates; geometry attributes and oriented triangles are checked separately by tests.

## Costs and limitations

- Coarser culling draws about 5.6% more triangles in the fixed view and 3.9% more during the sweep. Larger sectors were deliberately avoided.
- Sector capacity occupied 20,160,000 bytes (19.23 MiB) in this scene, with CPU and GPU buffers; original patch buffers remain as CPU sources for masks and LOD transitions. This is a CPU submission optimization, not a memory optimization.
- Attachments and mask refreshes still cost CPU work, though unchanged frames do not repack buffers. Active worker jobs and attachments retain the existing limits.
- An initial prototype benchmark startup encountered a native `GPURenderPipeline` type error. Subsequent fresh WebGPU and WebGL benchmark starts completed with zero preparation failures/errors. Follow-up investigation reproduced a related pending-pipeline race; its guard and native regression are documented below.

## Validation

- Four focused tests cover exact triangle/attribute packing, negative coordinates and bounds, masks, slot reuse, reference toggling and owned-resource disposal.
- Full automated suite: 547 passed, 3 skipped.
- Client production build and server TypeScript check passed. Existing bundle-size warning remains.

Streaming validation at render distance 64: 718 m travelled, 574 exact index-count/mask checks passed, zero preparation failures; the largest measured sector-index update was 0.8 ms. The whole-world travel check still reached 31.5 ms CPU work in one iteration, so this does not eliminate every streaming spike. Raw data: [streaming check](horizon-sector-streaming.json).

## Pending-pipeline crash fix

`src/core/PendingPipelineGuard.ts` protects the shared WebGPU renderer against drawing a native pipeline that `compileAsync` has not finished creating. Three r180 inserts the pipeline into its cache first. Another object can reuse it, or clearing the preparation queue can reveal the original mesh before it is ready. Only draws backed by a tracked unfinished compilation are deferred; unrelated errors still propagate and WebGL is unchanged. No scene scans or waits are introduced per frame. `render.pipelineDeferredDraws` counts deferred draws in profiler captures.

The native regression at `/scripts/pending-pipeline-check.html?guard=0` holds actual GPU pipeline completion until a queue reset and draw attempt. It reproduces `No pipeline set` and an invalid command-buffer submission. With the guard enabled (omit the query), the same case renders without validation errors and resumes the deferred mesh once compilation completes. See [before](pending-pipeline-before.json) and [after](pending-pipeline-after.json). This establishes a concrete pipeline race, but cannot prove every reported browser crash has this cause.

After this fix, the full suite passed **550 tests, 3 skipped**, and the production build passed. The guard adds regression coverage for shared pending pipelines, unrelated ready meshes, duplicate installation and unchanged WebGL behavior.
