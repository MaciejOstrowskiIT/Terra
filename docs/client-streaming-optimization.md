# Local terrain updates and shared client streaming budget

This change preserves render distance, world density, generator output, gameplay collision buffers and server authority. It addresses local terrain transitions, scheduling of client streaming work, temporary allocations and renderer submission cost.

## Local terrain transitions

`TerrainSeams` caches the transition plan separately for each coarse surface. Its cache key includes the canonical triangle indices, position attribute and finer neighboring surfaces. Unchanged surfaces keep their original filtered indices and vertex ranges. Changes to cave surfaces, replacement meshes, horizon masks and neighboring LODs invalidate the affected plans. Morphing updates only groups that depend on the morphing meshes, including one final update after completion.

Groups occupy reusable ranges in one shared indexed mesh. Retired adjacent free ranges coalesce; matching space is reused before growing the buffer. Vertex uploads mark only changed ranges. Small combined index data is repacked when topology changes; the mesh keeps one draw call and conservative bounds. This is not a separate Three.js mesh per seam or tree.

The topology scan no longer allocates vertex/edge arrays for every scanned triangle. Arrays are created only for actual transition triangles. Canonical filtering uses a sized typed array, surface descriptors are reused, bounds storage is reused, and world coverage containers are updated in place. These are structural allocation reductions; no Chrome GC trace was collected, so no claim is made that all GC spikes have been eliminated.

The reusable range allocator retains more capacity: in the travel check, the seam buffer counter grew from 491,520 to 983,040 bytes. This counts shared attribute/index capacity, not all JavaScript cache objects or total browser memory. The extra approximately 0.47 MiB of buffer capacity trades memory for fewer rebuilds and allocations.

## Shared scheduling

`StreamingBudget` supplies a **soft 3 ms CPU-work budget per client frame**. Unrelated gameplay elapsed time is not deducted. Terrain collider activation, chunk attachment/details/regional batching, horizon attachment, terrain transitions and material preparation charge the same budget. Engine and multiplayer client start it before collision streaming; standalone `World.update()` starts its own frame by default.

Optional horizon/material work can be deferred. Bounded aging permits progress after eight frames under sustained load. Urgent ground and atomic visual seam repairs preserve traversal and closed terrain boundaries. Existing ready-ground gating remains in place. The authoritative server retains its synchronous collision-loading behavior and does not use this camera-dependent client budget.

The limit is deliberately **not a hard frame-time guarantee**. Individual mesh construction, Rapier steps and TSL/native compilation cannot be interrupted midway. Mandatory transitions, bounded retirement and starvation prevention can exceed it. Underground-region attachment and network-state application were not moved into a new global scheduler.

Profiler counters: `streaming.shared.usedMs`, `streaming.shared.overrunMs`, `streaming.shared.deferred`, plus existing `terrain.seams.*` counters. Seam statistics additionally expose `rebuiltSurfaces` and `updatedVertices` for checking local invalidation.

## Renderer finding and controlled comparison

The first capture found **1,024 attribute uploads over 256 measured frames**, or four per frame, even in a stationary scene. In Three r180, `Attributes.update()` calls the backend on every render for `DynamicDrawUsage`, regardless of the version. Seam attributes/index now use default static usage and explicit version/update-range invalidation. Dynamic buffers that actually animate elsewhere in the game were left unchanged.

Raw [before capture](streaming-render-before.json) and [after capture](streaming-render-after.json) were collected at the same seed, position, resolution and settings, but their total CPU results varied in opposite directions. They do **not** demonstrate an overall game-FPS improvement by themselves.

A [controlled alternating comparison](streaming-render-seam-ab.json) therefore used the same loaded World, camera samples and buffer capacity in one WebGPU session. A cloned geometry selects the previous dynamic upload policy before first use; the other geometry uses explicit updates. Two uninstrumented repetitions per condition use 64 warm-up and 256 measured submissions each. Detailed phases measure operations separately and add overhead.

| Uninstrumented CPU submission mean | Dynamic upload policy | Explicit updates |
| --- | ---: | ---: |
| Stationary camera | 0.892 ms | 0.641 ms |
| Camera sweep | 1.003 ms | 0.810 ms |
| Attribute uploads per measured frame, detailed phases | 4 | 0 |
| Whole-scene draw calls, stationary | 132 | 132 |
| Whole-scene triangles, stationary | 532,726 | 532,726 |

Scene: `benek1`, position −196/49/−833, generator 2, water 5, render distance 32, detail distance 4, 1920×1080 DPR 1, adaptive quality disabled. Counts remained 57 detailed, 32 middle and 82 horizon patches. The comparison isolates upload policy on the current buffer layout; it is not a complete old-versus-new game benchmark or a GPU timing measurement. It shows CPU submission throughput in the local in-app browser, excluding gameplay physics/UI and with GPU waits outside timing.

Remaining steady renderer costs are projection/culling, node updates, per-object draws and bindings/uniform changes while the camera moves. Nested probe timings overlap, so their totals must not be added or interpreted as exclusive CPU percentages. Further renderer work should target a fresh full-game capture rather than assuming these required operations can all be removed.

## Streaming travel check

Reference: [previous transition implementation](terrain-seams-streaming-webgpu.json). New run: [local caching/shared budget](streaming-local-after.json). Same task-driven harness, seed `alpine-asasd`, 1280×720, render distance 64, detail distance 6, 718 m travel. The original detailed world remains loaded: 121 near chunks and 266 horizon patches at the end.

| CPU work per travel iteration | Reference run | New run |
| --- | ---: | ---: |
| Mean | 1.941 ms | 1.586 ms |
| P95 | 6.9 ms | 6.9 ms |
| P99 | 11.2 ms | 9.9 ms |
| Maximum | 14.3 ms | 12.5 ms |

Worker scheduling, JIT/GC and task counts differ; these single runs are indicative and not statistically controlled FPS measurements. The new run completed 768 horizon mask checks with zero preparation failures and zero captured GPU errors. The transition update reached **6.8 ms during travel and 10 ms including startup**. Shared charged work reached 8.6 ms during travel despite its 3 ms soft target. Outliers therefore remain; this change does not claim to eliminate every stutter.

## Validation and reproduction

- Full suite: **564 passed, 3 skipped**. Client/server TypeScript and client production build passed. Existing large-bundle warning remains.
- Focused tests cover unchanged-group caching, local uploads, negative coordinates, morphs, holes, released-slot reuse without stale triangles, shared-budget accounting, starvation prevention and safe collision progress with an exhausted budget.
- [WebGL fallback capture](streaming-render-webgl.json): zero preparation errors, same stationary draw/triangle counts and zero idle attribute uploads.
- Full single-player smoke check (`performance-streaming-check`): world reached “All chunks loaded”, entered first-person with standing/ready ground and no captured console errors.
- Run `/scripts/render-submit-bench.html?seamAB=1` for the controlled policy comparison; `/scripts/regional-streaming-check.html` for travel. These harnesses do not run the full gameplay simulation.

Key integration files: `src/world/TerrainSeams.ts`, `src/core/StreamingBudget.ts`, `src/world/World.ts`, `src/world/ChunkManager.ts`, `src/world/DistantTerrain.ts`, `src/core/RenderPreparation.ts`, `src/physics/TerrainPhysicsManager.ts`, `src/core/Engine.ts`, `src/network/MultiplayerGame.ts`. No new dependencies, save schema or player controls are introduced.
