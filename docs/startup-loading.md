# Startup loading optimization

Changes are developed on `codex/startup-loading`, based on weather fix `33c7ace`. Weather was pushed to master separately. No render distance, object density or authoritative server simulation limit was reduced.

## Scheduling and readiness

- `StartupView` defines a conservative horizontal camera footprint plus the entire local collision neighborhood, including behind the player. It handles negative coordinates and wide viewports. Workers and main-thread attachments prioritize safe ground, then the visible landscape, then background detail.
- The loader waits for detailed terrain/decorations in that footprint, final regional vegetation batches, relevant material preparation, local transitions and the adjoining horizon. It also retains the GPU fence and 16 stable completed-frame checks. Readiness resets for regeneration/respawn; there is no fixed-duration unlock.
- Terrain generation starts before sequential gameplay-effect warmups finish, overlapping worker CPU work with renderer initialization. Gameplay-effect warmups are retained to avoid moving their first-use cost into combat or equipment interaction.
- Streaming uses an 8 ms **soft** budget under the loader and returns to 3 ms once it releases the view. Other callers of World without a loader retain the normal budget. Atomic native collider or renderer operations cannot be interrupted and may overrun it.
- Single-player and multiplayer share presentation readiness. The server continues its authoritative simulation regardless of camera readiness.

## Material preparation

Regional vegetation can replace multiple chunk meshes. Previously their intermediate source meshes were also queued for material preparation. A newly queued regional replacement now supersedes pending preparation of its sources. Their existing visibility is preserved until the replacement commits. Final render objects still receive real Three.js compilation and GPU bindings.

Small compatible-material batches amortize scene selection/setup. Batches are capped at two objects and shrink after expensive calls; fast calls gradually restore the cap. No material-only shortcut marks a new mesh compiled. Lease, detach, disposal and pending WebGPU pipeline protections remain in place.

## Generated-data cache

`GeneratedChunkCache` runs in Web Workers. It stores raw generated buffers and procedural details **before** gameplay mutations, entrance clipping, harvesting or saved building filters. The cache is not a world save or authority source.

Key fields: explicit cache revision, layer (chunk/horizon), seed, generator version, persisted generation parameters, water version/river settings, LOD, resolution and stable coordinates. Cosmetic settings and request epochs do not invalidate identical generation. Increase `TERRAIN_CACHE_REVISION` whenever generation code changes without a generator-version change.

- `terra-generated-terrain-v1`: at most 192 entries / approximately 64 MiB.
- `terra-generated-horizon-v1`: at most 256 entries / approximately 16 MiB.
- FIFO eviction and accounting are atomic across worker transactions. At most two pending writes per worker; data is cloned before original buffers transfer to the client.
- Unavailable/blocked storage, rejected writes, cache misses and read deadlines fall back to generation. Saves use their existing databases and schema.
- Diagnostics: `terrain.cache.hits`, `terrain.cache.misses`, `terrain.cache.readMs`, `horizon.cache.hits`, `horizon.cache.misses`; the completed loader also exposes a `data-startup-report` record for benchmark tools.
- Add `&terrainCache=off` to bypass both caches for comparison. Deleting **only these generated-data databases** clears disposable cache data without deleting player/world saves.

## Deferred tools

Settings import `DebugPanel`, testing controls and developer visualization modules on first opening. F9/F10 import the profiler UI and its stylesheet on demand. Gameplay settings, workshop controls and profiler features remain available. Pending imports check disposal before creating UI/resources; failed settings initialization cleans up partial resources before allowing retry.

The production main JS chunk changed from approximately 1,008 kB (320 kB gzip) to 942 kB (300 kB gzip). Rapier and Three.js remain necessary initial dependencies; this does not make the application a small download.

## Measurements

Use `scripts/startup-task-bench.html?seed=startup-perf-fixed&terrainCache=off` in development. It instantiates the real Engine against the game's HTML, runs actual physics/streaming/rendering, and pumps completed work through message tasks. This avoids hidden-tab requestAnimationFrame throttling. **It measures startup throughput and CPU callback cost, not display FPS or isolated GPU execution time.** The script accesses internal Engine members for diagnostics only and is not part of the production entry point.

Baseline was an isolated worktree of `33c7ace`. Both versions used the same seed, 1280 x 720 viewport and default world settings/camera spawn. Captures were separate runs; browser/JIT/driver state and OS scheduling were not controlled like a lab benchmark. Native baseline captures with normal frame scheduling are also possible, but hidden-tab throttling makes their wall time unreliable for direct comparisons.

| Capture                       | Ready view | Entire startup queue settled | Meshes prepared | Final draw calls / triangles | GPU errors |
| ----------------------------- | ---------: | ---------------------------: | --------------: | ---------------------------: | ---------: |
| Baseline, run 1               |    9.345 s |                      9.345 s |             223 |                127 / 473,078 |          0 |
| Baseline, run 2               |   10.282 s |                     10.282 s |             223 |                127 / 473,078 |          0 |
| Optimized, cache off, run 1   |    6.338 s |                      7.196 s |             146 |                127 / 473,078 |          0 |
| Optimized, cache off, run 2   |    6.794 s |                      7.336 s |             143 |                127 / 473,078 |          0 |
| Optimized, initial cache fill |    4.781 s |                      5.183 s |             147 |                127 / 473,078 |          0 |
| Optimized, full cache hit     |    6.177 s |                      6.711 s |             147 |                127 / 473,078 |          0 |

The two cache-off runs skipped 135/138 queued intermediate sources. The final cache-hit run restored 57/57 terrain chunks and 32/32 horizon patches. **These captures do not establish that cache alone reduced total startup time on this device**: the cache-hit run was slower than the preceding cache-fill run, while material-preparation CPU time also varied substantially. The confirmed changes are fewer prepared render objects, a shorter measured readiness path and unchanged final scene counts. Cache usefulness depends on storage speed versus generation cost, especially on different devices/resolutions.

Startup callback P95 increased from 30.8–32.7 ms in the baseline to 40.0–54.2 ms in these optimized captures; maximums also varied (139–147 ms baseline, up to 206 ms optimized). More work is packed under the loader and there are fewer cheap waiting frames. This is **not** evidence of improved gameplay frame time. The normal gameplay budget returns on entry, but background first-use TSL compilation is indivisible and may still cause a spike. Further renderer profiling and slower-device measurements remain useful.

Raw captures accompany this document as `startup-task-before*.json`, `startup-task-after-cold*.json`, `startup-task-cache-fill-final.json` and `startup-task-warm-final.json`.

## Blank UI sandbox

The exact seed `blank` uses existing chunk streaming and matching Rapier triangle colliders with flat two-triangle tiles. Ground is sea level + 8 m. All generated vegetation/resources, fauna, caves, surface waterways and the survey beacon are excluded. Weather stays clear and mild. Player controls, inventories, crafting, manually placed buildings, saves and developer tools remain available; existing manually saved mutations are not erased. The normal generators are unchanged for all other seeds.
