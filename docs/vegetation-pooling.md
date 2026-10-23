# Reusing vegetation render state

The change targets recurring CPU-side TSL graph construction during chunk streaming. Render distance, detailed radius, density, LOD thresholds, model geometry, colors, resource IDs and authoritative gameplay are preserved.

## Implementation and lifetime

- `VegetationBatchPool` retains the actual `InstancedMesh`, UUID and matrix/color attribute objects and arrays. Reacquisition resets transforms, layers, visibility, population, bounds and a lease token. Updates rewrite buffers in place with dirty upload ranges. Idle slots are hidden and detached.
- Near slots are keyed by geometry/material/capacity. Minimum capacity remains 1024, selecting Three r180's attribute-instancing path. Idle retention is bounded by 1024 slots, 128 per key and **80 MiB of estimated instance buffers**. Overflow slots are disposed. Active objects are never reduced to satisfy this budget. The byte budget does not include JavaScript shader graphs or all VRAM.
- `TerrainChunk` merges only identical kind/geometry/material combinations. Common trunks become one batch per chunk; oak/autumn crowns can also share one batch. Original per-instance model color, transform, ID and hit/removal addresses are retained. Other shapes and materials remain separate. Static mesh transforms no longer rebuild each frame.
- `RenderPreparation` caches prepared geometry/material-version/fog/environment signatures. Warm recycled meshes bypass `compileAsync`. Lease checks reject stale queue entries and prevent old asynchronous completions from revealing a newly assigned mesh. Source changes still require preparation; failure keeps the existing fallback.
- Forest tiles use a separate pool with 16 idle slots. Custom attributes have fixed 1024-entry buffers, preserving graph references across reuse. Root placement, shader LOD and fog remain unchanged.
- Full disposal evicts cached slots and owned forest geometry through normal Three.js disposal events. Shared near geometry/materials remain owned by `DetailResources`. No renderer-library code or UUID/cache keys are patched.

New diagnostics: `vegetation.pool.*`, `forest.pool.*`, `render.preparation.compiled/reused`; preparation export metadata includes cache-hit/compile counts. Resource/food reload tests cover stale ownership and removed-instance restoration.

## Actual-world streaming comparison

`/scripts/vegetation-streaming-bench.html` uses the actual `World`, workers, preparation queue, renderer and CPU renderer diagnostics. Settings are identical before/after: **alpine-asasd, landscape 64, detail 6, density 1, object reach 1, simulation 160 m, water version 5, 2560×1305 WebGPU, DPR 1**. Camera starts at X/Z 137/292, ground+80 m, pitch −0.18/yaw −1.2. It waits for streaming and preparation, warms up, samples 10 seconds stationary, then follows three 8-second 640 m legs forward/back/forward at 80 m/s. Forest adaptation is disabled for repeatability.

| Travel measurement (24 s) | Before | After |
| --- | ---: | ---: |
| Frames with node builds | 428 | 3 |
| Total node-build CPU | 1729.7 ms | 6.6 ms |
| Maximum node-build work/frame | 12.0 ms | 2.3 ms |
| Preparation CPU | 1863.6 ms | 0 ms |
| Mean renderer-submission CPU | 1.685 ms | 1.525 ms |
| Mean frame interval | 4.409 ms | 4.180 ms |
| p95 / p99 interval | 8.2 / 8.4 ms | 4.3 / 4.4 ms |
| FPS (refresh limited) | 226.8 | 239.2 |
| Frames over 50 ms | 0 | 0 |
| Final normal / horizon chunks | 121 / 266 | 121 / 266 |

After initial warmup, **377** acquisitions reused existing near slots; no additional near slots were created or evicted. The pool retained its initial **412 slots / 32,063,488 buffer bytes**. Three small lazy builds remained, so this is not a claim of zero renderer compilation everywhere.

The stationary view had identical **158 draws / 746,779 submitted triangles**. CPU submission remained effectively unchanged (1.662 vs 1.676 ms); that view did not expose significant compatible-species batching opportunities. Travel draw/triangle means vary slightly with asynchronous streaming timing, with unchanged density and population settings.

[Before report](vegetation-pooling-before.json), [after report](vegetation-pooling-after.json). Startup/first builds are excluded from these steady/travel samples. This is a world-renderer harness, not a complete gameplay benchmark or a reproduction of the user's unknown camera path.

## Steady submission cost: dense-model A/B

`/scripts/vegetation-batching-bench.html` isolates batching: **49 chunks / 1764 trees**, actual models/materials and `TerrainChunk`. The reference reproduces the previous per-species leaf/trunk grouping with identical instance values. Two reference/merged pairs run eight seconds each after warmup, at 2560×1305 WebGPU. This intentionally synthetic component scene is not a replacement procedural generator.

| Mean of two rounds | Reference | Merged |
| --- | ---: | ---: |
| Draw calls | 437 | 245 |
| CPU render submission | 3.438 ms | 1.815 ms |
| Sampled GPU render passes | 0.213 ms | 0.203 ms |
| Submitted triangles | 203,005 | 204,733 |

CPU submission dropped about **47%**, draws about **44%** in this component scene. Wider shared bounds submit slightly more offscreen triangles; models and visible tree population are preserved. Every round had zero intervals over 50 ms. Refresh-limited FPS is not a measure of maximum throughput. [Raw A/B](vegetation-batching-ab.json), [synthetic scene screenshot](vegetation-batching-parity.png).

## Validation and limits

**514 tests passed, 3 skipped**; strict client/server TypeScript and both production builds passed. The existing bundle-size warning remains.

The same streaming route also completed on the **WebGL 2 fallback**: 239.1 FPS, p95/p99 4.3/4.4 ms, maximum interval 12.5 ms, no intervals over 50 ms, three node-build frames (maximum 2.5 ms), and zero preparation CPU during travel. All 377 near-slot reacquisitions reused retained objects with no evictions. This is a compatibility check, not a WebGL before/after comparison. [WebGL report](vegetation-pooling-webgl.json).

The application also loaded `alpine-asasd` with WebGPU and completed world streaming after the changes. [Actual-world visual smoke check](vegetation-pooling-world.png).

First builds for unseen models/sources/contexts still cost CPU. Eviction, different biome mixtures and larger capacities may require cold slots. Pooling removes repeated preparation of retained objects; it does not make synchronous JavaScript inside `compileAsync` preemptible. Cross-chunk/global batching and GPU culling remain future options if a full-game profile still warrants them. Repeat the original capture on the RTX 5080/9900X to quantify full-game improvement; these measurements do not guarantee the same FPS or mobile performance.
