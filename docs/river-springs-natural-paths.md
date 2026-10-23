# Rocky river springs and varied river shapes

Available in hydrology **v5**, including existing v5 worlds after reload. No new seed or save reset is needed. The shapes are seeded: different reaches have different bends, while the same seed reconstructs the same world after streaming/reload.

## Rivers

`SparseRiverNetwork` selects at most one spring in each 24 × 24 drainage-node tile (1,152 m per side). Three seeded candidate sources compete by complete downhill route length. Routes shorter than 480 m or unable to reach a real terminal within their bounded planning footprint are rejected in full. Only selected routes carve terrain or render water; unselected depressions no longer produce artificial pond lakes. This replaces the previous rule that turned nearly every five-cell hillside drain into a separate river.

Routes merge into the same existing downhill graph. Discharge grows with distance from each contributing spring and adds at confluences; endpoint widths follow this discharge rather than an independent random multiplier at every node. Local riffles/pools still vary width inside each reach. All nine neighbouring source plans contribute to each queried node, so water is continuous across planning tiles and does not depend on loading order. Caches retain at most 128 source plans and 8,192 node discharge results. The existing terrain workers generate these plans lazily.

`NaturalRiverPath` compiles connected Hermite curves and asymmetric secondary meanders into 20 short segments per reach. Shared drainage endpoints and graph-derived tangents keep tributaries connected. Source headings, handle lengths, meander phase/amplitude and unequal secondary bends depend on the seed. Centerline support stays within a bounded 16 m margin for spatial lookups.

Widths have local constrictions and wider pools. Opposite banks have different widths; actual curvature determines deeper outer bends and shallower inner bars. Water, carved terrain, swimming currents/depth and Rapier still use the shared channel/vertex field. Both river debug views display actual curved paths.

The existing `riverSettings.meander` controls bend intensity; `minWidth`, `maxWidth`, `depthScale`, `bankWidth` and `flowScale` continue to apply. Effective minimum width remains 4.5 m to support the 2 m terrain/collision grid. V2/v3/v4 terrain algorithms remain unchanged. V5 channel geometry changes locally along rivers; river IDs, graph endpoints and stored gameplay records retain their identities.

## Springs

A rocky spring belongs to the first visible river reach with no incoming river. It is not generated at chunk edges, tributary junctions or ocean continuation nodes. Rock fissures/boulder springs have seeded geological clusters, a real open gap, and a short animated foamy outflow into the existing headwater pool and channel. Source rocks are fixed geological scenery rather than mineable resource nodes.

Rock buffers generate in the existing terrain workers. The same triangles supply Rapier collision in the existing active physics neighborhood. Per occupied chunk, rocks and outflows are each batched into one draw using existing materials. No new dynamic lights, reflection passes or per-source CPU animation are added. Near and horizon chunks stream the same source geometry and dispose their buffers on unload. Generated source data is reconstructed instead of stored in IndexedDB.

Sources near saved structures or loaded cave entrance exclusions are suppressed before rendering and collision attachment. Ordinary vegetation is excluded from their immediate footprint. The small cosmetic outflow sheet is separate from the canonical river surface and swimming volume.

## Controls

Development builds: **Settings → Water & fishing workshop → Inspect nearest spring** opens a free-camera view of the closest loaded spring; **F3** restores the player. It does not move the player's saved position. If no source is loaded, explore uphill along a river first. Existing **Show centerlines / Show flow / Show profiles** displays the updated paths.

## Validation and limits

Strict TypeScript and production build pass; Vite retains the existing large-bundle warning. **38 targeted checks pass**, including sparse network selection, complete routes, downstream width growth, genuine headwater placement, reconstruction/LOD ownership, actual Rapier rock collisions with an open water mouth, matching water/collision/swimming fields and connection endpoints. Geometry fixtures follow selected rivers instead of assuming a stream still exists at a deliberately pruned coordinate. This was targeted validation, not a full unrelated gameplay test run.

In the 4,608 × 4,608 m comparison area around the origin, old versus selected river edge counts were: `ggagag` 2,176 → 126, `xddd` 1,075 → 29, `alpine-2408` 1,347 → 88 (94–97% fewer edges). Observed full source routes reached 1,131–1,356 m. These are procedural topology measurements, not FPS benchmarks.

Earlier WebGPU inspection verified animated rocky outflows and the camera inspector. The archived `river-spring-xddd.png` predates sparse source selection; its old source coordinate is no longer a current fixture. The latest network change is validated through generated geometry and physics checks, without a new browser capture or sustained FPS measurement.

The routing graph still uses the existing drainage lattice, and conservative drainage can still make steep canyon-like banks. This adds varied continuous paths and visible springs, not hydraulic pressure, erosion simulation or fully sculpted spring caves. Springs near player buildings may be absent to protect existing construction.

Implementation: `SparseRiverNetwork.ts`, `RegionalHydrology.ts`, `NaturalRiverPath.ts`, `RiverSprings.ts`, `RiverSpringMeshes.ts`, `RiverHydrology.ts`, `RiverChannelField.ts`, `ContinentalGenerator.ts`, terrain chunk/worker/physics integration, debug views and the engine spring inspector. Regression checks include `tests/sparse-rivers.test.ts` and `tests/river-springs.test.ts`.
