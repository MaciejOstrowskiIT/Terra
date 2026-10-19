# Terrain-aware cave entrances

The former `CaveSurface.cutCaveEntrances` removed triangle centroids inside a fixed, axis-aligned rectangle. `CaveField` then made a roofless, constant-width ramp down that rectangle. This was the source of the rectangular excavation, rather than a misplaced decorative rock.

The running game now enables entrance generator **2**, while retaining cave graph generator **1**, terrain generators **1/2**, `c1` cave IDs, original chambers, mine tracks, crates and ore IDs. Only the exterior connectors change.

## Generation and geometry

- `CaveEntrance.ts` samples 16 directions and three distances around an existing underground endpoint. It checks elevation, terrain gradient, lateral approach slope, water clearance and region bounds. Suitable hillsides receive an entrance facing downhill, with no raised terrain or flattened mountain silhouette. If no suitable slope exists, a compact asymmetric rocky mound uses seeded angular variation and smooth radial falloff. Its displacement is exactly zero outside its influence.
- A shared signed-distance arch defines the opening and the descending connector. Width, height, side lean and wall irregularity vary by seeded entrance ID. The approach follows the local ground elevation; the inner end meets the saved chamber floor. The existing sparse marching-tetrahedra worker generates its walls, floor, overhang and ceiling.
- `CaveSurface.rebuildEntranceSurface` deforms the original heightmap locally, refines coarse triangles only in the patch, and clips triangles against the actual arch with bisected rim vertices. It does not delete a rectangular area. Rock color follows local climate/biome; raised rock faces have flat normals. Terrain beyond the patch keeps its original buffers and heights.
- Rapier uses the exact reconstructed surface vertex/index data. The cave shell uses the same mesh as its collider. Terrain skirt cuts follow the rotated connector and preserve the earlier fix for non-colliding curtains.
- `UndergroundWorldManager` applies and restores patches only as cave regions load/unload. Original data is kept in a WeakMap. Unchanged revisions skip reconstruction; affected near and horizon chunks share the pipeline. Geometry resources are disposed before replacement. LOD morphing is skipped on local aperture geometry so it cannot close across a live collider.
- Surface classification, underground shelter/weather exclusion, wildlife exclusion, vegetation clearing, construction protection and entrance teleporting understand the new orientation and mound height. Decorative rows of large stones are removed for new profiles; a few small stones remain beside the path.

## Configuration

The game sets `WorldConfig.caveEntranceVersion = 2` in `applyUndergroundConfig`. A standalone generator can explicitly use `1` for legacy fixtures. Set these optional generator settings before world loading:

```ts
caveEntranceSettings: {
  caveEntranceType: 'auto', // auto | hillside | rocky_mound
  terrainBlendRadius: 23, // metres; clamped to 16–30
  entranceIrregularity: 0.7, // clamped to 0–1
}
```

`auto` prefers a verified hillside. `hillside` also falls back to a mound if no safe slope exists; it never forces an unsupported floating opening. These are generator options, not live runtime sliders. Changing generator settings in an established world is not an in-game terrain-editing feature.

Existing developer controls are unchanged: **Settings → Underground workshop → Go to nearest entrance**, **Go to underground chamber**, **Cave wireframe**, **Physics colliders** and **Entrance markers**. No new gameplay key is required.

## Save compatibility and limitations

`UndergroundState` retains `version: 1` and adds lightweight `entranceVersion: 2` / `legacyEntranceRegions` metadata. On first upgrade, regions containing existing player structures, including a 64 m boundary margin, keep legacy entrances. Saved dungeon crates are identified through the container map and do not unnecessarily block the upgrade. Placed torches and dropped bags also do not block it. The preservation list persists; old bases, mined ores and emptied crates are retained. No generated mesh buffers are saved.

This deliberately means **a protected old base region may still show its original entrance excavation**. New safe regions use the new system. No world reset is required. The existing bounded network placement still rejects regions with unsuitable ground/water coverage, so a cave is not guaranteed in every region. Entrances are procedural low-poly geometry, not copies of the reference art. Full-world generation and the existing cave-collider construction cost are unchanged; this change does not claim to eliminate all streaming spikes.

## Validation

270 tests pass across 16 suites. The 11 new checks cover deterministic profiles and unchanged graph/ores/mines/loot, asymmetric compact falloff, hillside orientation, local surface reconstruction/restoration, unchanged remote chunks, identical rim coordinates at a chunk border, real generator v1/v2 terrain, bounded horizon geometry, full connector headroom, real Rapier player traversal **both ways for both entrance types**, and save/base preservation. TypeScript strict checks and the production build pass; Vite retains the existing bundle-size warning.

Significant changes: `CaveEntrance.ts`, `CaveSurface.ts`, `CaveField.ts`, `CaveNetworkGenerator.ts`, `CaveMeshGenerator.ts`, `CaveSkirts.ts`, `UndergroundWorldManager.ts`, `UndergroundState.ts`, `UndergroundResourceGenerator.ts`, `UndergroundLightingManager.ts`, `CaveTypes.ts`, `world/types.ts`, `TerrainGeometry.ts`, `TerrainMorph.ts`, `ChunkManager.ts`, `tests/cave-entrances.test.ts`. The old skirt test uses a valid flat legacy fixture instead of zero-amplitude continental terrain.

Browser verification: the new entrance was inspected with WebGPURenderer in the separate `entrance-refactor-01` world. The browser error log was empty. [In-game screenshot](terrain-aware-entrance.jpg). This is a visual check, not a controlled performance benchmark.

## Rocky faces and biome vegetation

The mound now combines intersecting rock planes and offset shoulders, with smooth falloff only on its outer soil apron. Steep faces and the portal rim use rock color; gentle shelves retain the original biome ground color. Several instanced outcrops frame the mouth, embedded in the generated surface and outside the walking corridor.

`EntranceAppearance.ts` provides a shared slope/rock mask for terrain colors and vegetation. Native plants follow the deformed ground; trees and large rocks are excluded from raised terrain and the approach, while grass survives on gentle shelves and around the base. Up to 128 deterministic candidate tufts per entrance reuse existing grass batches, respect vegetation density and are suppressed in harsh/nonvegetated biomes. The actual aperture and steep rock stay clear.

`ChunkManager` retains original detail candidates in a WeakMap and reconstructs the detail list on refresh. Loading/unloading a cave therefore restores excluded native plants and never stacks duplicate entrance grass. The rendered surface and Rapier cave/surface buffers still share their geometry; no decorative mesh hides a rectangular cutout.

Current validation: **272 tests pass**; TypeScript and production build pass. Real capsule entrance/exit tests for mound and hillside remain green. Added checks cover grass on upper shelves, the walking corridor, deterministic tufts, density/biome exclusion and matching deformed ground heights. Browser WebGPU verification used the Autumn Forest world `rocky-forest-1`; console error log empty. Screenshot: [rocky entrance with grass](rocky-entrance-grass.jpg).
