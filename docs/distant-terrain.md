# Independent distant terrain

The landscape renderer now has three layers. This is a tiled Distant Terrain Mesh, rather than a geometry clipmap: a fixed world-aligned grid is simpler to integrate with the current heightmaps, workers and chunk colliders.

| Layer | Generation and lifecycle |
| --- | --- |
| Near | Existing terrain, vegetation, resources and exact collision buffers. Existing seed/version generation is unchanged. |
| Middle | Existing chunk streaming, reduced terrain/water tessellation, no full vegetation or spring geometry. Near/middle radius is capped independently of the landscape radius. |
| Horizon | Separate height/color sampling worker and independently streamed heightfields. Optional static forest stands share this worker; no full resource trees, grass, buildings, AI, colliders, river meshes or cave generation. |

## Horizon implementation

`DistantTerrain` owns one worker with one request in flight and at most two ready responses. Each tile spans eight base chunks: at the normal 128 m chunk size this is 1024×1024 m, sampled on a 32×32-cell grid. It uses the existing versioned `TerrainGenerator.height` and biome colors. It never calls `generateChunk`.

The queue is reprioritized when crossing half a tile (512 m at default chunk size), or changing landscape distance. A conservative prefetch margin covers movement between those updates. One returned tile is attached per frame; at most two obsolete tiles are retired per frame. Stale asynchronous responses are rejected. A failed worker is restarted up to twice. Reset/disposal terminates the worker and disposes tile geometry/materials.

Loaded near/middle chunks cut aligned holes in the coarse index buffer. Only horizon tiles affected by a changed chunk are remasked. Existing GPU index buffers are reused, and removing a normal chunk restores its coarse replacement in the same world update. Downward seams cover tessellation differences, including hole boundaries. All neighboring horizon tiles sample the same world coordinates. Existing terrain morphing now also samples the previous coarse tile when middle terrain arrives; the active collision neighborhood never morphs. New horizon tiles fade in over 450 ms using one shared node material. Three.js frustum culling and static transforms remain enabled.

The old middle terrain path forced a full 2 m river grid even when requesting a distant LOD. Its visual-only path now honors the requested segment count and omits procedural spring meshes. Normal gameplay/server generation retains the original river grid and outputs.

## Settings

Settings → Rendering:

- **Landscape distance (chunks):** 2–64. At 128 m per chunk, 16 = 2.048 km, 32 = 4.096 km, 64 = 8.192 km. The default is 16; existing saved graphics preferences are retained. Balanced long view selects 24.
- **Full detail distance:** existing near-terrain radius; the middle ring extends one chunk further, capped at six. Raising landscape distance does not multiply this footprint.
- **Simulation distance (m):** 96–256. Single-player wildlife uses this reach with a 45 m sleep margin. Client terrain/building collision neighborhoods remain complete and expand at the higher setting. Server simulation and its union of player collision neighborhoods do not depend on this local option.
- **Object detail reach:** 0.5–1.5 multiplier for existing shader vegetation fading. It does not alter world generation, vegetation density, resource IDs or saves.

Multiplayer exposes corresponding local settings under **Graphics / view distance** in its overlay. They modify a presentation config, without mutating the server's welcome config, AOI or simulation. Remote AI remains authoritative; this change does not request remote buildings or creatures at horizon distances. Existing nearby instanced buildings remain rendered; distant door/flame animation work is limited locally.

## Metrics and reproduction

- Existing F9 HUD / F10 profiler: FPS, draw calls, rendered triangles and loaded geometry count. Queue accounting includes the separate horizon worker.
- World status: near/middle/horizon counts, selected range, last regular/horizon worker generation times.
- Multiplayer graphics panel: FPS, per-frame draw calls/triangles, regular/horizon counts and generation times. Render counters are reset per submitted frame.
- `npm run dev`, then open `/scripts/world-render-bench.html?radius=8`; repeat with `radius=32`. The harness uses the actual World/ChunkManager/WebGPU renderer at 1280×720, DPR 1, seed alpine-2408, detail radius 3, hour 9, fixed position and the same slow camera rotation. It waits for all normal and horizon streaming, then 3 s of warmup and 15 s of sampling. `&travel=1` additionally moves 1.5 km to exercise streaming; it is not the static comparison.

Recorded single-pass browser observations:

| Measurement | Before, 1.024 km | After, 1.024 km | After, 4.096 km |
| --- | ---: | ---: | ---: |
| Regular chunks | 213 | 57 | 57 |
| Full-detail chunks (included above) | 37 | 37 | 37 |
| Independent horizon tiles | 0 | 16 | 88 |
| Mean submitted draw calls | 219.1 | 181.8 | 206.9 |
| Mean rendered triangles | 414,665 | 404,767 | 462,610 |
| Mean FPS | 237.2 | 239.8 | 239.7 |
| p95 frame interval | 4.3 ms | 4.3 ms | 4.3 ms |
| Initial streaming | 2.42 s | 1.00 s | 3.33 s |

These are renderer-only observations, not complete-game/mobile benchmarks. Runs appear refresh-limited near 240 FPS, so they do not establish GPU headroom or promise an FPS increase. The clearest result is bounded regular-chunk work: the 4 km landscape still has the same 37 detailed chunks. Shader/driver cache state was not independently controlled, so startup and maximum-frame observations should not be treated as precise speedups. The same harness/import setup was used for before/after; its standalone raw Three.js import can produce a duplicate-import warning in Vite, unlike the normal game entry.

A separate alternating-order Node measurement at ggagag, chunk 6,4, requesting 16 segments: preserved old river-grid path 4225 vertices / 8192 triangles, mean 25.29 ms; visual-only middle path 289 vertices / 512 triangles, mean 8.34 ms (six fresh-generator runs each). This isolates generation and does not measure browser GPU time.

Raw reports: [static comparison](distant-terrain-measurements.json), [middle generation](middle-lod-generation-measurements.json), [scripted travel](distant-terrain-travel-validation.json). The travel sample had no browser errors, but did retain two frame intervals above 50 ms; first-time chunk/shader work is not fully eliminated.

## Compatibility and limits

Generation metadata, persistent resource IDs, saves and network protocol were not changed. Fine river/cave collision meshes remain gameplay data. No new dependency or renderer was introduced.

Horizon terrain intentionally omits inland water details and gameplay objects; narrow river beds and tiny features cannot be represented faithfully at a 32 m sampling interval. [Distant forests](distant-vegetation.md) now add lightweight visual stands. Atmospheric weather can reduce effective visibility. This uses skirt seams and geometric morphing rather than exact crack-free clipmap stitching; steep boundaries deserve further visual coverage. Initial streaming/compilation can still hitch, and extreme teleports may briefly expose not-yet-generated terrain. There is no claim of mobile FPS certification, exhaustive biome/seed coverage, or a complete solution to all gameplay performance spikes.

Final validation: 495 tests passed, 3 skipped; strict client/server TypeScript and production builds passed. A real WebGL 2 fallback run completed streaming/rendering without console errors. The full game loaded the 4 km setting with 37 detailed chunks, 20 middle chunks and 88 horizon tiles, retaining player collision and survival HUD. Existing PostgreSQL metadata was checked during local deployment: server configuration preserves its old graphics shape so the saved world loads without migration or deletion.
