# Terrain LOD transitions without vertical curtains

Follow-up: [local caching, reusable ranges, shared scheduling and renderer upload fix](client-streaming-optimization.md). Measurements below describe the initial implementation.

Live surface terrain no longer uses downward skirts. Near and middle meshes contain only their original surface triangles; horizon patches no longer duplicate vertices or emit 128 m walls around masked cells. The legacy `terrainGeometry(data, size, true)` option remains available for compatibility and cave-skirt regression fixtures; live constructors and cave surface regeneration explicitly select `false`.

`TerrainSeams` replaces only coarse triangles touching a finer neighbor with a transition strip. Each refined boundary includes the finer grid's actual edge vertices, even with non-power-of-two resolution ratios. A center fan fills the original coarse triangle without overlapping corner strips or zero-area vertical faces. Heights, normals and colors match the fine boundary and blend across the coarse boundary cell. All strips share one indexed mesh and the existing terrain material, adding at most one draw call.

The detailed mesh, its collision buffers, terrain generator and saved data are unchanged. Removed cave triangles are never supplied as replacement-strip input. Cave surface regeneration invalidates the visual topology, including when only a middle-distance cave patch changes. During a LOD morph, shared grid edges stay anchored and transition strips follow the live vertex buffers; only the interior morphs.

Topology updates on local chunk revisions and relevant horizon-patch arrival/retirement. Loading a distant unrelated horizon patch does not rebuild transitions. Static views do not repack buffers. The short existing LOD morph can update transition vertices; reusable growing typed buffers avoid creating individual meshes or allocating per vertex. Geometry and borrowed-source references are released on disposal.

## Measurements and checks

The render-distance setting and loaded world extent were not reduced. In the existing fixed-camera benchmark (`benek1`, −196/49/−833, 1920×1080 DPR 1, render distance 32, detail distance 4, WebGPU), loaded counts remained 57 near, 32 middle, 82 horizon patches / 24 sectors:

| Metric | Previous sector implementation | Without curtains |
| --- | ---: | ---: |
| Sector buffer capacity | 20,160,000 bytes | 6,541,056 bytes |
| Whole-scene draws, fixed view | 131 | 132 |
| Whole-scene triangles, fixed view | 551,137 | 532,726 |

Raw [render measurement](terrain-seams-render-webgpu.json) and previous [sector measurement](horizon-sector-webgpu.json). CPU/GPU timings were obtained in separate runs and are noisy; the table compares structural counts, not promised FPS gains.

The [WebGL fallback check](terrain-seams-render-webgl.json) completed with zero preparation failures/errors and the same fixed-view draw/triangle counts. The [mountain overview check](terrain-seams-mountain-webgpu.json) also completed with zero GPU validation errors; [captured view](terrain-seams-mountain.png).

The task-driven travel check covered 718 m at render distance 64: 678 horizon mask checks, zero preparation failures and zero captured GPU validation errors. Final transition mesh: 3,720 triangles, 3,920 live vertices, 491,520 bytes reserved after growth during travel. Static transition update time was zero. [Raw streaming measurement](terrain-seams-streaming-webgpu.json).

That run recorded a **12 ms maximum transition update during startup/streaming**. Reduced invalidation cuts unnecessary rebuilds, but there is no hard per-update time budget; startup/JIT/GC spikes are still possible. The task-driven check excludes gameplay physics and UI and is not a game-FPS benchmark. The visual overview mode skips travel and reports no travel timings.

Seven focused tests cover exact fine-edge matching at middle/horizon boundaries, non-power-of-two ratios, negative coordinates, live morphs, nonvertical winding, coarse-triangle restoration and disposal, cave holes, static buffer reuse and anchored morph edges. Full suite: **557 passed, 3 skipped**. Production client build and server TypeScript check passed; the existing bundle-size warning remains.

Run `npm run dev`, then `/scripts/regional-streaming-check.html` for travel or `/scripts/regional-streaming-check.html?overview=1&x=-3328&z=-3328` for an oblique mountainous overview (`alpine-asasd`). Append `&renderer=webgl` to select the fallback renderer.

Profiler counters: `terrain.seams.triangles`, `terrain.seams.updateMs`, `terrain.seams.bytes`. No player settings, save migration or new dependencies are required. Unloaded terrain still arrives through the existing worker streaming system; rapid debug-flight movement can outrun generation.
