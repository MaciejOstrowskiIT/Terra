# Regional vegetation batching and budgeted chunk details

## Rendering and ownership

`RegionalVegetationBatches` combines compatible near vegetation meshes in **2×2 chunk regions** (256×256 m at the default chunk size). Geometry/material must match. Groups containing a single source keep their original mesh. A batch is capped at 4,096 instances; oversized mod sources retain original rendering without dropping content. Food visuals remain chunk-local.

Original chunk meshes and their exact instance IDs/matrices remain available for targeting. Once a regional mesh is prepared, its source meshes detach from the scene graph rather than being drawn twice. World-space transforms and colors are copied exactly. Harvesting and hit reactions update corresponding regional slots immediately. Unloading zeros those slots immediately, then schedules compaction. New/replacement regional buffers use the existing bounded mesh pool and preparation queue; old geometry remains visible until its replacement is ready. Debug/isolation feature tags are preserved.

The regional pool bounds idle retention to 128 meshes / 32 MiB of instance buffers. Active batches are bounded by loaded near chunks, not world extent. Source interaction buffers remain allocated; this trades extra nearby memory for fewer draw calls. Shader graph memory and complete VRAM are not covered by the buffer estimate. Distant terrain, render/detail distances, density, models, world/save versions and authoritative multiplayer logic are unchanged.

## Streaming work

`ChunkManager.workBudgetMs` defaults to a **3 ms soft CPU budget** for retire/attach/detail/rebuild work. Near terrain and its existing synchronous physics callback are exposed before decorative work. Ground in the player collision neighborhood may exceed the budget to avoid starving required collision. Detail refresh requests queue instead of rebuilding every requested chunk in one call.

`TerrainChunk` detail assembly is resumable. Resource metadata, matrix/color filling, bounding-sphere accumulation and instance-address creation yield in slices of 64 instances. A partial batch stays hidden until detail work and persisted mutations have been applied. Cancellation releases partial buffers and invalidates ownership; reset rejects obsolete worker results through the existing epoch mechanism.

Regional rebuilds are limited to one compatible group per update and only start while budget remains. They are capped in size, but each rebuild/upload is still atomic. **The budget cannot preempt a Three.js shader build, driver upload, terrain mesh construction or Rapier collider call.** Physics behavior has not been weakened or deferred on the server. This is meaningful workload splitting, not a hard maximum frame-time guarantee.

Diagnostics: `streaming.cpuMs`, `streaming.detailJobs`, `streaming.refreshJobs`, `streaming.budgetMs`, `vegetation.regional.*`. The queue count includes unfinished details and regional replacements.

## Measurements

The world-renderer comparison uses `benek1`, (-196,49,-833), view toward (250,0,-640), WebGPU, 1920×1080, DPR 1, log depth, render 32/detail 4, generator 2/water 5, adaptation off. Queues settle before warmup and 10 s measurement. It excludes gameplay/UI/physics.

| Static world | Before | Regional batching |
| --- | ---: | ---: |
| Draw calls | 166 | 146 |
| CPU render submission | 2.711 ms | 2.343 ms |
| Sampled GPU passes | 0.328 ms | 0.315 ms |
| Submitted triangles | 427,341 | 521,825 |
| Near / middle / horizon chunks | 57 / 32 / 82 | 57 / 32 / 82 |

The larger culling units submit about 22% more triangles in this coastal view; the measured GPU difference is small, not a claimed GPU speedup. CPU differences from short runs include scheduling/JIT noise. Raw [before](regional-batching-before.json) / [after](regional-batching-after.json).

The browser subsequently throttled background RAF to ~1 Hz. That RAF-based dense run was discarded. `scripts/regional-batching-bench.html` instead measures **fixed render-call batches**, excluding timer waits, with 512 measured submissions per phase and two reference/regional pairs. It uses 49 chunks / 1,764 trees, actual models, identical matrices and colors. This is CPU submission throughput, **not gameplay FPS or frame intervals**.

- Draws: **245 → 114** in both pairs.
- Triangles: **204,733 → 205,633**.
- CPU submission: reference **2.964 / 1.412 ms**, regional **0.537 / 0.480 ms**.
- Sampled GPU: reference **0.206 / 0.197 ms**, regional **0.197 / 0.131 ms**, only 4–7 samples per phase.

The large CPU variation between reference rounds limits precision; no fixed speedup or GPU guarantee is claimed. [Dense raw results](regional-batching-dense.json).

`scripts/chunk-detail-budget-bench.ts` compares eager and staged assembly of a synthetic 2,048-tree chunk after warmup. With a 0.5 ms requested soft detail budget, eager calls took **2.46–6.21 ms**. Staged terrain construction took **0.11–0.42 ms**, then 5–6 detail slices, with maximum individual detail slices **0.52–0.78 ms**. Counts remained 2,048 resources / 4,096 instances. This CPU-only check excludes GPU uploads, worker generation and Rapier. [Raw results](chunk-detail-budget.json).

## Validation

New tests cover world matrices/colors across negative region coordinates, exact source targeting after detachment, immediate harvesting updates, neighbor preservation on unload, canceled preparation, persisted changes during staged assembly, partial-buffer cleanup and urgent ground despite an exhausted budget. Existing save, server and gameplay behavior is exercised by the repository's test suite; multiplayer load testing is not part of these renderer measurements.

**529 tests passed, 3 skipped**; strict TypeScript and production build passed, with the existing large-bundle warning. The test event typing correction was also rechecked with all five new feature tests.

`scripts/regional-streaming-check.html` exercises actual workers and preparation while moving 718 m on `alpine-asasd`, render 64/detail 6. It pumps message tasks rather than background-throttled RAF, so this is a **lifecycle and synchronous CPU-work check, not game FPS/frame time**. Initial/final near chunks: 121/121; horizon 260/266. Queues settled, preparation failures were zero, and both worker error strings were empty. Regional pool: 124 meshes created, 143 reused, no evictions, about 9.65 MB of instance buffers at the end. Streaming work p95/max was 0.4/1.8 ms. Complete travel work (world update + preparation + render submission, excluding waits and gameplay physics/UI) reached 29.7 ms; the streaming budget does not cap renderer compilation or the entire frame. [Raw lifecycle report](regional-streaming-check.json).
