# Stage 11 — procedural underground exploration

## Architecture and lifecycle

The existing terrain facade selects generator v1 or v2 without alteration to their height functions. Cave generator **c1** adds independent deterministic graphs in 512 m macroregions. IDs include seed, terrain-generator version and coordinates. Seeded graph edges produce curved capsule fields, chambers, walking bypasses around shafts, dead ends and occasional ravine-like spaces. Climate, depth and geology select limestone, frozen or mineral colors, temperature and mineral distribution. Adjacent macroregion networks remain separated by solid rock; cross-region tunnel portals are not implemented.

`CaveField` indexes nearby SDF primitives into sparse 16 m blocks. The worker samples only occupied blocks on a globally aligned 2 m lattice. Marching tetrahedra welds indexed vertices, removes degenerate triangles and computes normals facing the air. Seeded 3D noise perturbs the rock, while a blended floor field keeps rooms and curved tunnel joints walkable. This is additional geometry beneath the heightmap, not a full-world voxel allocation. Mesh buffers transfer from a dedicated worker and are never serialized into saves.

Openings have matching surface physics: `CaveSurface` removes triangles from the original heightmap index buffer along a graded entrance. The manager installs cave geometry and a matching static Rapier trimesh **before** opening the surface. It restores caps before unloading distant colliders. Old index buffers are retained per chunk to prevent progressively cutting or losing the cap. Terrain vertices and procedural terrain sampling stay unchanged. Vegetation inside an activated mouth is refreshed away, and wildlife navigation rejects the opening.

Planning is lazy, with one nearby region planned per frame and a bounded 24-entry plan cache. Streaming prioritizes nearby networks, allows one mesh worker job at a time, bounds ready results and retains at most three nearby networks. ID/epoch checks reject obsolete results after fast movement, reset or seed changes. An occupied underground region stays loaded; startup waits for its collision before restoring a saved underground position. Invalid positions fall back to the existing safe-spawn process. Worker errors leave surface caps closed and expose a development retry control.

Cave rocks use node materials with a separate local-light set instead of the surface sun/hemisphere. Vertex entrance illumination fades into darkness. A preallocated eight-light pool, default active limit six, chooses nearby held/placed torches, campfires, mine lanterns and glowing formations. Lights do not cast shadows. Geometry and materials are reused, decorations and ore are instanced, and shader variants warm before play. Surface ocean/river/lake sheets hide underground; cave pools use their own clipped water geometry. Weather rendering/audio is excluded under rock while the authoritative weather simulation continues.

## Gameplay and persistence

| Feature      | Behavior                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| Entrances    | Dry hillside/mountain cuts, sinkholes and crevices; one or occasionally two per suitable network              |
| Cave biomes  | Limestone, frozen and deep mineral; depth blends rock colors, climate and geology affect distribution         |
| Minerals     | Copper, tin, iron and crystal; stable IDs, finite yield, progressive mining and normal tool wear              |
| Mines        | Connected timber-supported drifts, sleepers/rails, lanterns, collapsed dead ends and three finite-loot crates |
| Water        | Level SDF-clipped pools in suitable terminal limestone basins, kept shallow and walkable                      |
| Atmosphere   | Pooled dust/drips, glowing mushrooms/crystals and filtered spatial ambience with short echoes                 |
| Survival     | Shelter excludes rain/wind, frozen caves are cold, and existing campfire heat is retained                     |
| Torch warmth | Held torch adds 1.5°C local heat; placed torch adds up to 2°C within 2.5 m                                    |

| Ore        | Durability | Total yield | Minimum mining tier   |
| ---------- | ---------: | ----------: | --------------------- |
| Copper Ore |        180 |          12 | 1: stone pickaxe      |
| Tin Ore    |        150 |          10 | 1: stone pickaxe      |
| Iron Ore   |        260 |          14 | 2: reinforced pickaxe |
| Crystal    |        220 |           6 | 2: reinforced pickaxe |

Mining uses `ResourceTargeting`, `GatheringSystem`, existing hit effects and atomic inventory mutations. No separate inventory or smelting system was added. Crates are ordinary persistent storage buildings with the shared UID allocator and transfer UI. Stable cave-crate tokens prevent re-seeding loot after refresh or unload, including after a crate is destroyed. Torch placement uses the existing building validation, colliders and persistent records.

Save **version 9** accepts existing versions 1–8. Cave metadata has independent generator version 1, blocked/activated region keys and crate-token mappings. Existing building regions plus a 48 m margin are reserved when cave metadata is first introduced. A later planned entrance intersecting a newly saved structure reserves its region before activation. No saved building is moved or deleted. Unsupported cave metadata is refused without overwriting the original save. Seed and terrain-generator identity scope generated caves and resource IDs. Ore damage/depletion, torches and loot share the existing coherent save transaction. The last safe player position can be underground; no generated mesh or particle positions are saved.

## Controls and configuration

- Craft **Torch** from **3 Wood + 2 Fiber**, taking 2 seconds. Put it in the hotbar and select **1–6** for handheld light.
- With a torch equipped, **B** selects its building preview; **LMB** places it on a suitable floor/deck. **R** rotates, and **RMB/Escape** cancels.
- Craft **Reinforced Pickaxe** from **8 Wood + 16 Stone + 3 Fiber Rope**, taking 6 seconds. Select it and use **LMB** to mine valuable ore.
- **E** opens mine storage; normal inventory transfers apply. Campfires use the existing placement, fuel and cooking systems.
- **Settings → Underground lighting** controls **Nearby dynamic lights** (1–8, default 6) and **Dust, drips & ambience**. Audio respects normal mute/volume and starts after a user gesture.
- Development-only **Underground workshop** offers **Grant cave exploration kit**, **Go to nearest entrance**, **Go to underground chamber**, **Retry cave worker**, graph/region/entrance/ore markers, wireframe, physics, biome labels, visibility and streaming diagnostics. All visual debug overlays start disabled.

For a quick preview, run `npm run dev`, open `/?seed=stage11-validated`, grant the exploration kit and use a chamber or entrance button. Wait for **Enter world**. The kit changes inventory in that test seed. Debug teleports retain the normal loading/collision gate; they do not bypass safe spawning. A migrated base may deliberately reserve its nearby cave region, so a fresh seed is useful for inspection.

Generation constants and network topology live in `CaveTypes.ts` and `CaveNetworkGenerator.ts`; lattice/sparse-field settings live in `CaveField.ts` and `CaveMeshGenerator.ts`. Biome thresholds and temperatures are in `CaveBiomeManager.ts`. Ore durability/yield/tier requirements live in `HarvestingRules.ts`; ore placement/decorations are in `UndergroundResourceGenerator.ts`. Streaming distance/caps and integration controls are in `UndergroundWorldManager.ts`, and light/audio bounds are in their respective managers. Cave topology changes require a new cave generator version and explicit compatibility handling.

## Significant changed files

| Files                                                                                                                                                                                  | Responsibility                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `src/underground/CaveTypes.ts`, `CaveNetworkGenerator.ts`, `CaveField.ts`, `CaveMeshGenerator.ts`, `CaveGeneration.ts`, `CaveSurface.ts`                                               | Deterministic graph, sparse SDF extraction, real surface cuts                   |
| `src/workers/cave.worker.ts`, `src/underground/UndergroundChunkManager.ts`, `CaveRegion.ts`, `UndergroundWorldManager.ts`                                                              | Async generation, streaming, matching colliders, integration and debug controls |
| `src/underground/CaveBiomeManager.ts`, `UndergroundResourceGenerator.ts`, `DungeonGenerator.ts`                                                                                        | Biomes, minerals, formations and abandoned mines                                |
| `src/underground/UndergroundLightingManager.ts`, `CaveAtmosphere.ts`, `UndergroundState.ts`                                                                                            | Local lighting, effects/audio and versioned metadata                            |
| `src/core/Engine.ts`, `src/world/World.ts`, `Sky.ts`, `TerrainChunk.ts`, `ChunkManager.ts`, `types.ts`                                                                                 | Lifecycle, sunlight/weather/water separation and terrain hooks                  |
| `src/physics/TerrainPhysicsManager.ts`, `src/player/PlayerSpawnManager.ts`, `src/wildlife/AnimalNavigation.ts`                                                                         | Ore collider lookup, safe underground recovery and entrance avoidance           |
| `src/resources/ResourceTargeting.ts`, `HarvestingRules.ts`, `HarvestEffects.ts`, `ResourceIdentity.ts`, `GatheringSystem.ts`                                                           | Generalized harvest batches, ore yields, tiers and hit feedback                 |
| `src/items/ItemRegistry.ts`, `src/crafting/RecipeRegistry.ts`, `src/combat/WeaponRegistry.ts`, `src/equipment/HeldItemRenderer.ts`, `src/ui/ItemIcons.ts`, `src/debug/GatheringHUD.ts` | Torch, pickaxe, mineral items, recipes, held models and HUD                     |
| `src/building/BuildingRegistry.ts`, `BuildingGeometry.ts`, `BuildingController.ts`, `BuildingService.ts`, `BuildingRenderer.ts`                                                        | Placed torches, floor probes, crate persistence and shared fire lighting        |
| `src/survival/Environment.ts`, `src/weather/WeatherRenderer.ts`, `WeatherManager.ts`                                                                                                   | Heat, underground shelter, weather exclusion and cave HUD                       |
| `src/persistence/WorldMutationStore.ts`, `src/inventory/InventoryPersistence.ts`                                                                                                       | Version 9 migration and cave mutations                                          |
| `tests/underground.test.ts`, `tests/cave-systems.test.ts`                                                                                                                              | 40 new unit/integration tests                                                   |
| `index.html`, `src/style.css`, `README.md`, `docs/stage-11.md`, `docs/stage-11-cave.jpg`                                                                                               | UI labels, documentation and preview                                            |

## Validation results

- **`npm test`: 202 passed, 0 failed**, including 40 new underground tests and all 162 existing tests.
- **`npm run build`: passed**, including strict TypeScript validation and the Vite production build. The dedicated cave worker builds separately. Existing large Three.js/Rapier bundle warnings remain.
- Real Rapier tests walk the capsule into/out of an opening with matching cut terrain and traverse eight curved tunnel routes in both directions. Additional tests check wall/ceiling collision, normals, valid triangles, shafts and safe floor placement.
- Tests cover seed/order determinism, stable IDs/connectivity, sparse-block continuity, macroregion boundaries, both terrain generators, old-base preservation, worker concurrency/cancellation, pinned occupied regions and resource cleanup.
- Real targeting/mining integration verifies ore yield, pickaxe wear, depleted instance/collider removal and persisted mutation. IndexedDB tests verify torches, crate transfers/no duplicate loot, old save migrations and underground position recovery below sea level.
- Survival tests check cave temperature, weather exclusion and retained campfire warming. Tests also verify surface water hides underground and restores outside.
- WebGPU browser inspection verified held torch light, mine supports/tracks, cave shelter HUD, absence of surface weather/ocean artifacts and restored underground position after reload. No console errors/warnings were captured in the final preview.

The preview reported roughly 170 FPS while stationary, but this is **not** a sustained traversal benchmark, a hardware-independent target or a WebGL 2 device test. Worker extraction in the inspected region took approximately 250–350 ms off the main thread. Diagnostics showed about 1.3 MiB of cave mesh buffers; this excludes other JS state, textures, GPU copies and physics memory.

## Remaining limitations

- Networks are complete within individual macroregions; they do not connect across region borders.
- A 2 m extraction lattice produces stylized/faceted rock. Independent visual/physics LOD and higher-resolution detail are not implemented.
- Entrance variants share graded grid-aligned surface cuts with rock/ice decoration; natural overhanging arches are not separately sculpted.
- Water is static, shallow and limited to clipped terminal basins. There are no flowing underground streams, swimming, dynamic fluid levels or deep flooded exploration.
- Torches are floor/deck placeables with unlimited fuel. Wall-mounted attachment and fuel consumption are not implemented.
- Mine tracks are basic short sections. There is no minecart simulation, human NPC or boss.
- Ambience is synthesized rather than recorded. Fog/dust and dripping are inexpensive approximations, not volumetric simulation.
- Whole networks stream as a unit. Mesh upload and collider attachment still use bounded main-thread work; debug long-distance teleports may show loading. Buffer diagnostics do not measure total memory, and WebGL 2 plus sustained movement performance need device testing.

![Mine tunnel, torch and cave shelter HUD](stage-11-cave.jpg)
