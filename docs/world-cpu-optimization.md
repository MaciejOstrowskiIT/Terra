# World CPU and interaction optimization

This pass preserves render/detail distances, geometry, density, world generation, saves and server authority. It addresses two measured CPU costs rather than reducing world content.

## Anchored transforms

`StaticWorldTransforms.ts` calculates local/world matrices once for **world-anchored** chunk roots and their children, then disables automatic local/world matrix recalculation. It is used by near chunks, middle chunks, horizon terrain and distant forest batches. Geometry morphing, shader wind, material uniforms, visibility and instance-matrix animations continue independently.

Camera, sky, actors, held equipment and moving props are not frozen. This utility assumes an identity scene transform and must not be used for objects under moving parents. `VegetationBatchPool.acquire` restores world-matrix updates before reuse so a recycled mesh receives its new chunk's world transform. Frozen roots are recomputed before freezing again.

`scripts/world-optimization-bench.html` wraps the scene matrix update and uses the actual World, workers and renderer. Seed `benek1`, camera (-196,49,-833) looking toward (250,0,-640), 1920×1080 DPR 1 WebGPU, log depth, render 32/detail 4, adaptation disabled. Waits for queues, warms 3 s, samples a static view for 10 s. This is a world-renderer benchmark, not full gameplay.

| Measurement | Before | After |
| --- | ---: | ---: |
| Scene matrix-update CPU | 0.214 ms | 0.057 ms |
| CPU render submission (includes matrices) | 2.376 ms | 2.109 ms |
| World update CPU | 0.052 ms | 0.043 ms |
| Sampled GPU passes | 0.308 ms | 0.326 ms |
| Draw calls / triangles | 166 / 427,341 | 166 / 427,341 |
| Near / middle / horizon chunks | 57 / 32 / 82 | 57 / 32 / 82 |
| p99 frame interval | 4.5 ms | 4.4 ms |

Matrix CPU fell about 74%, renderer CPU about 11% in these short runs. GPU differences are small and no GPU speedup is claimed. Refresh-limited frame intervals do not establish maximum game FPS. [Before](world-cpu-before.json), [after](world-cpu-after.json).

## Resource targeting broadphase

The native instanced raycast loops over every instance in a nearby batch even for a 3 m interaction ray. `InstanceRaycastIndex.ts` adds a conservative 8 m local XZ grid of transformed instance bounds. Only candidates overlapping the ray segment's XZ bounds proceed to the existing exact `Mesh.raycast`; IDs, geometry, near/far, layers and hit points are retained. World-to-local conversion supports translated, rotated and scaled chunks. Long/unbounded rays and changed population fall back to native instanced raycasting.

Indices are created only when a chunk is actually queried, then prepared in slices of at most 32 instances per batch query. Exact native raycasting remains active until preparation is complete; there is no delayed interaction or incomplete hit set. Resource removal and hit reactions refit the changed instance; no full index rebuild occurs per frame. Chunk disposal releases indices, which do not attach to pooled GPU meshes. Existing underground/custom harvest chunks without the optional method retain their native path. Rapier occlusion remains in `ResourceTargeting`; rewards, damage and multiplayer validation remain authoritative in the existing services/server.

Diagnostics expose `targeting.raycastCandidates` and `targeting.instancePopulation` in profiler counters, plus `render.world-matrices` during detailed capture.

`npx tsx scripts/resource-targeting-bench.ts` uses an actual TerrainChunk, models and two batches for a synthetic dense 1,024-tree fixture. Five measured rounds follow warmup; each makes 1,200 short queries through trunks and empty directions.

| Dense interaction benchmark | Before | After |
| --- | ---: | ---: |
| Mean CPU / 1,200 queries | 169.985 ms | 7.816 ms |
| Mean CPU / query | 0.142 ms | 0.0065 ms |
| Instance candidates / round | 2,457,600 | 29,272 |
| Hit checksum, every round | 408,096 | 408,096 |
| Single cold chunk construction sample | 7.962 ms | 12.694 ms |

This is about 22× faster targeting in that synthetic dense case, **not 22× game FPS**. The initial eager prototype added index setup to chunk attachment; the final version defers it to bounded query-time slices. The cold chunk sample was still higher and includes allocation/JIT effects; no universal attachment budget or startup speedup is claimed. No index is built for unqueried chunks. Active indices use maps/typed arrays, trading extra nearby memory and incremental setup for less repeated CPU work. [Before](resource-targeting-before.json), [after](resource-targeting-after.json).

## Validation and scope

524 tests passed, 3 skipped; strict TypeScript and production build passed. The existing bundle-size warning remains. New tests compare exact hit sets with Three for transformed chunks, negative grid coordinates, near/far constraints, layers, removal and moved instances. They also verify static-vs-dynamic transforms and pooled reuse at another world position.

AI cadence, server simulation, physical collision activation, world density and graphics quality have not been reduced. A new full-game capture is still needed to identify the next bottleneck; these measurements do not account for the complete gameplay/UI/physics stack.

The final lazy-index version also completed the existing streaming route: `alpine-asasd`, render 64/detail 6, density 1, 2560×1305 WebGPU, three 640 m legs at 80 m/s. During 24 s of travel it recorded p95 4.3 ms, p99 8.3 ms, maximum 12.4 ms, zero intervals over 50 ms, and 377 pooled near-mesh reuses without eviction. Final near/horizon counts were 121/266. This is a compatibility/smoothness check, not an isolated before/after comparison of gameplay FPS. [Travel report](world-cpu-travel.json), [visual check](world-cpu-travel.png).
