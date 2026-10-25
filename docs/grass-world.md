# Streamed grass in normal worlds

The `feature/grass` integration promotes the `blankgrass` blade model into an independent client visual layer. The original `blank` and `blankgrass` sandboxes remain isolated. World height, resource IDs, tree positions, physics and server authority are unchanged.

## Biomes and ground

`ContinentalBiomes` and the legacy `BiomeGenerator` expose a continuous optional `grass` coverage value alongside the existing biome name. The same climate/altitude/slope/water weights drive the ground palette and coverage:

- Desert transitions become sand; coverage reaches zero before the categorical Desert boundary.
- Mountain transitions become snow, retaining exposed rock on steep faces. Mountains and Snowy mountains have no grass.
- Ocean/beach heights and river/lake shores exclude grass. Beaches and the immediate shore use sand, with coverage gradually increasing inland.
- Lowlands/forests retain green ground, with seasonal/dry tint variation; tundra/swamps reduce coverage.

Only presentation colors and the new coverage channel change. The existing biome names, forest/snow climate signals and deterministic gameplay detail generation are preserved. The generated terrain cache revision is **4** so older cached colors/masks are rebuilt. This disposable cache is separate from saved mutations and generation metadata.

## Rendering and streaming

- **16 m tiles**, loaded only over already-loaded detailed terrain; no new full terrain chunks or distant grass simulation.
- A single dedicated worker receives tiny extracted terrain/habitat patches and transfers instance matrices/colors back. It does not generate another world or sample a second terrain generator.
- Roots use barycentric interpolation of the actual rendered triangle grid. Triangle validity masks exclude clipped cave openings. Entrance revisions invalidate old tile/mask data.
- A bounded 128-tile map with a retained outer ring until the shader fade completes (reclaimed earlier only under tile-cap pressure), one in-flight job and one upload per frame under the shared streaming budget. Nearby tiles take priority. Epoch/request IDs reject obsolete work.
- Opaque instanced ribbons: **35 triangles/clump near**, **15 triangles/clump far**. Extra blades shrink smoothly at 24–32 m; draw-range switches use 36/40 m hysteresis outside that band. These switches retain the same mesh, full index buffer and GPU bindings; they never queue shader preparation or hide the tile. Distance fade and wind are anchored to each instance's terrain root, not the chunk origin. A 900 ms smooth reveal starts only after backend preparation makes a tile drawable; draw counts and instance matrices stay fixed during the reveal. Each pooled mesh owns reusable root and yaw/scale attributes (20 bytes/instance) and shares the same material. Frustum culling, opaque root collapse and frozen world transforms avoid alpha sorting and recurring instance uploads.
- Wind reuses regional weather vectors and shader time; wetness/snow reuse the existing weather fields. Underground views hide the surface layer.
- A small occupancy texture suppresses grass under foundations and floor pieces, updating on building edits and coarse camera crossings. The clearance is deliberately conservative around edges.
- Old decorative grass cones are skipped by presentation, without removing/reindexing saved gameplay details. Existing flowers/reeds/shrubs are retained only where the habitat supports them.

## Controls

Single-player: **Settings → Rendering → Grass**. Multiplayer: **Graphics / view distance**.

| Setting | Range / default |
|---|---|
| Enable grass | On/off, default on |
| Grass density | 0–2×, desktop default 1× |
| Grass distance | 16–96 m, desktop default 56 m |
| Grass wind | On/off |

On coarse-pointer devices, fresh local defaults are density **0.6×** and distance **40 m**. Saved choices override these defaults. Preferences use the existing local graphics storage and do not enter world-generation metadata or server commands. Landscape render distance remains independent.

**Settings → Grass performance** exposes active tiles, clumps, queue length and last worker/upload timing. The profiler records `grass.tiles`, `grass.clumps`, `grass.queued`, `grass.generationMs`, `grass.uploadMs` and stale-result counts.

## Validation and limits

Full automated suite: **684 passed, 3 skipped**. Client TypeScript/production build and server TypeScript checks passed. Tests cover excluded biomes, smooth coverage transitions, deterministic placement, exact triangle height, cave holes/revisions, density/off settings, async cancellation/reset, sandbox isolation, foundation clearance and save metadata compatibility.

Browser verification on `alpine-2408` covered terrain streaming while walking, visible shoreline exclusion, Grass controls, full disable/re-enable and no recorded renderer errors. One settled diagnostic snapshot showed 47 tiles / 31,544 clumps with no queued jobs. This is a functional observation, not a desktop/mobile GPU benchmark; the earlier 40×40 m sandbox comparison is not a performance guarantee for the whole world. Physical mobile hardware and a manual multi-client session were not tested. Existing Three/Rapier bundle warnings remain.

The layer is visual and has no mowing, collision or gameplay rewards. Building clearance uses a conservative 2 m occupancy grid; unsupported/non-aligned custom terrain grids conservatively omit grass. Grass is kept within the detailed terrain area and is not generated on horizon meshes. Smooth LOD morphing between blade geometries is not implemented; hysteresis, distance fading and population reveal cover the current transitions.

Key files: `GrassWorld.ts`, `GrassTileData.ts`, `grass.worker.ts`, `GrassGeometry.ts`, `GrassMaterial.ts`, `GrassExclusion.ts`, `ContinentalBiomes.ts`, `BiomeGenerator.ts`, `World.ts`, `TerrainChunk.ts`, `GeneratedChunkCache.ts`, `AdaptiveResolution.ts`, `RenderingSection.ts`, `MultiplayerHUD.tsx`.
