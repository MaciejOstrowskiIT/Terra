# Terra — procedural survival prototype

TypeScript, Three.js WebGPU, Rapier and deterministic streamed terrain, with React presentation. Stage 11 adds worker-generated 3D caves beneath the existing heightmap, real traversable surface openings, mine dungeons, minerals, torches and underground survival. Regional weather, wildlife, combat, crafting, modular buildings and IndexedDB saves remain integrated. Existing worlds retain their terrain generator; new seeds use version 2. Stage 13 adds placeable workshops, smelting, bronze/iron progression, equipment upgrades and repairs. Multiplayer, human NPCs and terraforming remain outside this stage.

## Launcher and session startup

Opening the site shows a lightweight React **Singleplayer / Multiplayer** launcher. Singleplayer lists saved seeds from the existing IndexedDB database or accepts a new seed; **Play world / Continue world** imports the local game runtime. Multiplayer reuses the server URL, character profiles and display name form; **Connect** initializes shared content, connects to the server and then loads its game presentation. The server supplies the world configuration and seed. A seed link opens local world configuration with that seed prefilled; `?multiplayer=1` opens server configuration. Neither link starts a session automatically. **Main menu** returns from singleplayer to mode selection with a page reload, releasing the previous session.

Three.js, Rapier, game styles and simulation modules are excluded from the initial launcher dependency graph. No save schema or database version changes were made. `src/app/SingleplayerRuntime.ts` owns offline startup; `src/app/GameBootstrap.ts` prepares the shared shell/content only after Play or Connect. World loading still uses the existing readiness checks rather than a fixed delay. Build with `npm run build`, then run `npm run check:launcher` to verify deferred imports and print the initial asset size. Asset size is not a measurement of time to playable world.

## Vehicles — Stage 19

Craft and place a **two-seat Wooden Boat** or **Bicycle** through **B → Structures**. **E** boards/exits, **WASD** drives, **Shift** pedals faster and **Space** brakes the bicycle. Boats use existing water volumes, current and Rapier hull collisions. Shared strategies, Colyseus seat/movement authority, streamed models, IndexedDB/PostgreSQL saves, `api.vehicles` and **F10 → Vehicles** are integrated. See [vehicle architecture, controls, mod API and limitations](docs/vehicles.md).

Vehicle-specific `Definition.ts`, `Model.ts` and `Strategy.ts` live under `src/vehicles/vehicle/<name>/`. The shared controller dispatches registered strategies and optional preparation hooks; adding another vehicle does not require changing that controller. Existing IDs, saves and registration APIs are preserved.

**Shift+E** while looking at your empty, stopped vehicle packs it into your inventory, retaining its damage. **RMB** exits building mode directly, including the open radial picker; **B** opens the picker.

## React UI

Normal worlds now use **streamed instanced grass** with continuous sand/snow/grass biome transitions. Mountains, deserts and beaches exclude grass. Configure **Settings → Rendering → Grass** (density, distance, wind); controls are local and independent of landscape render distance. See [grass rendering and settings](docs/grass-world.md).

Visual grass prototype: open **`?seed=blankgrass`** for a 40 × 40 m meadow with green ground, instanced blades, flowers, GPU wind, density/distance controls and a fixed-camera A/B benchmark. Ordinary worlds are unchanged. See [grass study and recorded results](docs/grass-study.md).

Tablet keyboard covers: choose **Controls → Keyboard + touch look** for WASD plus finger camera control. The mode selector remains available in-game. The radial building picker supports slide-to-preview/release-to-select gestures. See [tablet controls and UI](docs/tablet-controls.md).

Building **B** now has a React radial picker (B to choose, RMB to exit, categories, central cost preview), triangle floors, **− / =** foundation elevation (10 cm steps, up to +3 m), downward stairs anchored to an upper floor edge, and build-order-independent roof seating joints. See [building controls and compatibility](docs/building-workshop.md).

The game UI renders through React: main menu, HUD, loading/death overlays, inventory/equipment, crafting, stations, storage, campfires, building, skills/perks, settings, touch controls, multiplayer and profiler. Entry: `src/ui/react/shell/AppShell.tsx`; feature views: `src/ui/react/features/`. `main.ts` creates Engine and `src/ui/GameUICoordinator.ts` separately, connecting them through `src/core/GameClientAPI.ts`. Engine owns simulation/rendering and sends semantic UI notifications through an interface; the coordinator owns panels, HUD, loading presentation and lazy settings registration. `src/ui/WorkspaceCoordinator.ts` shares cursor-safe workspace transitions and cleanup between single-player and multiplayer. `src/ui/MultiplayerUICoordinator.ts` separately owns multiplayer HUD/settings/test-tool presentation through `src/network/MultiplayerClientAPI.ts`; transport, prediction and authority remain in the network/game services. Existing domain services and authoritative multiplayer commands remain unchanged.

React subscribes to cached snapshots and bounded telemetry updates. It does not rerender the UI on every game frame. Canvas maps/charts, pointer compositor transforms and Three.js rendering retain their appropriate drawing paths. Settings retain a detached lil-gui compatibility model; all displayed controls render in React. See [UI architecture and validation](docs/react-ui-migration.md).

Inventory and hand crafting refresh from committed service events while open; world/weather revisions do not rebuild their views. Queue timing and survival bars use a separate 10 Hz cadence. Unchanged multiplayer inventory/crafting/progression packets no longer restore these read models. Stations and storage retain their existing bounded updates for now.

UI CPU measurements: **F10 → UI → Start / restart UI capture**, close F10 and use the panels, then return to **Stop UI capture** and export **JSON**. Capture is opt-in and continues while the profiler is closed. Multiplayer has equivalent start/stop/download controls under **UI performance**. React render timings are available in development React; production still measures adapter CPU work. Inventory, skills, storage/stations, campfires, settings, test tools and the single-player profiler share guarded panel transitions, Escape and movement suspension.

Settings update individual controls through cached subscriptions. Collapsed folders do not mount their inputs; search still includes them and restores their original open/closed state when cleared. Live values are sampled at 5 Hz while the panel is open, without rerendering the whole settings tree.

Development preview: open `/scripts/ui-preview.html` on Vite for disposable inventory, storage, production/repair station and campfire fixtures without Engine or world generation. **Advance 10s** moves fixture production. It never writes normal saves and is excluded from the production entry. Restart an existing Vite process after module renames from `.ts` to `.tsx` if it retains old import URLs.

## Rivers, swimming and fishing — Stage 13.7

New seeds use **hydrology v5**: the 48 m drainage lattice carves downhill channels with shallow riffles, deep pools, inner gravel bars and deeper outer bends. Existing v5 worlds now use a [shared river field](docs/river-field-refactor.md): full reach bounds fix missing incoming tributaries, while terrain, water meshes, Rapier bed vertices and swimming share a bounded 2 m vertex field. Coastal continuations connect false inland sea-level terminals to the actual coast. Reload to apply the fix; no new seed is needed. Tributary and outlet clipping fixes also apply to saved v4 worlds, while their existing bed heights remain unchanged. Older v2/v3 worlds retain their terrain; unsupported legacy water may become dry. Water uses shared TSL materials with flow/depth attributes, shore foam and underwater fog/audio. See the [river continuity and depth changes](docs/river-continuity-depth.md).

V5 rivers also have [rocky headwater springs and varied natural paths](docs/river-springs-natural-paths.md): sparse source-to-lake/ocean networks replace the dense parallel hillside streams. Each 1,152 m source tile selects at most one complete river of at least 480 m; tributaries merge and channel width grows downstream. Seeded curves, unequal banks and small animated flows beneath collidable source rocks remain. Reload an existing v5 world to apply this change, including removal of discarded channels; no save reset is required. Development **Water & fishing workshop → Inspect nearest spring** opens a free-camera preview; **F3** returns to the player. Source geometry streams with terrain and is suppressed near existing buildings.

Deep water automatically enables swimming in the existing Rapier controller. **WASD** moves, **Space** rises, **C / Left Ctrl** dives, **Shift** swims faster. Use C to avoid the browser's Ctrl+W shortcut. Oxygen is visible underwater and persists; zero oxygen causes gradual drowning damage.

Save schema **12** migrates older worlds while retaining their hydrology. River regression checks cover the reported `ggagag` location, unchanged saved terrain, downhill continuity, chunk seams and real Rapier raycasts beneath rendered water. Strict TypeScript and production build pass. WebGPU swimming/diving, oxygen recovery and fishing presentation were checked in-browser; longer device-performance stress runs remain necessary.

Craft a **Fishing Rod**, line and bait; equip it, **hold/release LMB** to cast into water, then reel on a bite. Release LMB to reduce tension. Five species use water/depth/climate/time/weather/bait weights; catches use the normal inventory and campfire cooking. **[Stage 13.7 guide](docs/stage-13-7-water.md)** documents architecture, controls, mods, diagnostics and limitations. Development Settings → Water & fishing workshop provides supplies, bank inspection and disabled-by-default overlays. A disabled mod example lives in `public/mods/fishing-example/`.

## Character progression — Stage 18

**K / Skills** opens 15 learning-by-doing disciplines, level 1–100 XP bars, character level 1–50, perk points and interactive prerequisite branches. Perks and equipment affect real health, stamina, oxygen, damage, armor, movement, harvesting and crafting. **TAB** retains armor slots and now displays derived attributes and weapon statistics. XP and perk spending are authoritative in multiplayer and saved atomically with gameplay; existing single-player and PostgreSQL saves gain optional versioned progression without a reset. **F10 → Progression** shows XP diagnostics; testing grants exist only in development single-player builds.

See the [Stage 18 guide](docs/stage-18-progression.md) for balance, controls, persistence, anti-farming rules, JSON mod API and server `MODS_DIRECTORY` configuration. `npm run test:progression` runs focused progression/network tests with an isolated PostgreSQL container.

## Run

World entry uses a readiness loader in single-player and multiplayer. It prioritizes safe ground, the complete collision neighborhood and a conservative footprint around the initial camera view, waits for final regional vegetation batches/materials and the adjoining landscape, then verifies GPU completion and stable completed frames. Other terrain streams in the background. The client uses an 8 ms soft streaming budget only while loading, then restores its normal 3 ms budget; indivisible renderer/physics calls can exceed either limit. No fixed timeout unlocks an unfinished view. Multiplayer authority continues on the server.

Generated terrain/vegetation data is cached in separate, bounded IndexedDB databases, including the distant horizon. Save mutations are always applied after reading raw cached data. Settings and the F9/F10 profiler UI load on demand. See [startup optimization and measurements](docs/startup-loading.md) for architecture, cache controls, before/after results and limitations.

Use the exact seed **`blank`** (or `?seed=blank`) for a flat UI sandbox: ground at sea level + 8 m, no generated plants/resources, wildlife, caves, rivers or survey beacon, and permanently clear weather. Walking, inventory, crafting, building, settings and profiler controls still work. Manually placed/saved objects remain persistent; this seed does not erase saves. Other seeds retain their existing generators.

Testing items and free building are available through **Settings → Testing & sandbox** in single-player and **Settings / Test tools** in multiplayer. Shared servers require `TEST_TOOLS_ENABLED=true` and the administrator key; access is per connection and expires on disconnect. See [testing tools](docs/testing-sandbox.md). Production configuration examples keep server testing disabled.

Node.js 22.12+ is required.

```sh
npm install
npm run dev
npm test
npm run typecheck
npm run build
npm run preview
```

Open the printed localhost URL, wait for solid ground, then click **Enter world**. The default seed is `alpine-2408`; any seed can be passed as `/?seed=my-world`. WebGPU automatically falls back to WebGL 2. Use `&renderer=webgl` to test that backend explicitly. Settings contains world generation, configurable Use controls and save retry. Player physics, item grants and survival debug tools are available only in the Vite development build. No remote models or textures are needed; Google Fonts are optional, with local fallbacks.

## Vertical building — Stage 13.5

The building menu includes **Floor Hatch Frame (20 Wood)**, **Hatch Door (10 Wood)**, **Wooden Ladder (12 Wood)** and **Stair Opening Floor (20 Wood)**, with matching physical openings and existing support/snap rules. Use **B** to build and **E** to open a hatch. Approach a ladder while holding **W** to catch it automatically: look slightly up to ascend, down to descend, or level to stop. **S** reverses the camera-selected direction; **Space** releases with a short reattachment delay. Automatic entry works at both the bottom and the upper landing, and is validated by the server in multiplayer. A supported upper landing is required; closed hatches and solid floors block the player. Existing stairs snap through the stair opening onto an adjacent upper floor.

Hatches and new pieces use save schema **11**. Mod API 1 exposes building definitions, openings, hinges, climb routes and sockets; a disabled example lives in `public/mods/vertical-example/`. Development Settings → Building workshop includes snap markers, ladder/hatch inspection and a vertical-access demo. **325 tests pass**, including real Rapier traversal and rotated/reloaded structures; strict TypeScript and production build pass. Controls, configuration, changed files and limitations: **[vertical building guide](docs/stage-13-5-vertical-building.md)**.

## Performance profiler — Stage 12.5

**F9** toggles the compact performance HUD; **F10** opens Performance DevTools (also available in Settings). The panel includes frame history, nested CPU timings, supported GPU timestamp samples, scene/resource inspection, chunk/worker queues, physics, AI, effects and memory trends. It starts hidden and does not change world saves. Rendering isolation is reversible and separate from AI simulation controls.

To investigate movement stutters: open **Recording → Start new recording (background CPU)**, close F10, enter the world and walk across chunk boundaries. Reopen F10, stop recording, select a slow frame in Timeline, then inspect CPU and Chunks. Export JSON/CSV locally. Controlled **Run A/B** experiments freeze camera/quality and restore the tested setting automatically. GPU timings, heap and other unavailable metrics are explicitly N/A; estimated buffer memory is not total VRAM.

Browser measurement at 1280×720/WebGPU found CPU renderer calls up to **88.1 ms**, compared with **1.4 ms** mesh creation and **9.7 ms** terrain physics activation. This identifies a phase to investigate, not the precise driver/shader/GC cause. A short controlled overhead comparison observed about **+0.10 ms CPU per frame**; results depend on scene/device. Full measurements, limitations, changed files and optimization priorities: **[profiler guide](docs/stage-12-5-profiler.md)**. This stage adds diagnostics rather than claiming the reported stutters are fixed.

**Validation:** 244 tests pass, including 27 profiler tests; strict TypeScript and production build pass. WebGPU movement recording, GPU samples, JSON export and restored A/B isolation were checked in-browser. WebGL 2 runtime behavior and long storm/cave stress runs require further measurement.

**Render-spike follow-up:** GPU → **Renderer internals** now separates synchronous TSL graph builds, pipeline/program creation, buffer creation/uploads, bindings and render-pass submission. Slow records include object/material identity where available. Streamed vegetation is prepared **one batch per frame**, using the real scene's lighting/fog, before becoming visible; the loading status reports the remaining batches. This reduces accumulated first-use shader work in a single render call. Individual graph builds can still take tens of milliseconds, and vegetation appears progressively. Optional `&profile=render` starts detailed capture from the first game frame; `&renderPreparation=off` disables preparation for investigation only. Neither flag changes world saves. **251 tests and production build pass.** See [render-spike investigation](docs/render-spike-follow-up.md) for evidence and limits.

## Mods and extensions

**Terra Mod API 1** loads JSON content packs and explicitly enabled bundled TypeScript plugins before the engine and world save. Packs can add items, recipes, weapons and food or patch existing definitions, animal behavior parameters and weather. Plugins also get typed damage/environment/world-loaded hooks and world-scoped JSON state. Both paths affect the existing gameplay registries; no duplicate inventory/crafting system is introduced. Examples ship disabled so existing worlds start with the vanilla profile.

```sh
npm run mod:new -- my-mod
# Or a typed behavior plugin:
npm run mod:new -- my-rules --plugin
```

Enable JSON packs in `public/mods/mods.json` → `enabled`, e.g. `["./my-mod/mod.json"]`, or plugins by filename in `plugins`, e.g. `["my-rules"]`. Reload and use a **new world seed**. **Settings → Mods & API** reports the active profile, fingerprints and patch conflicts. JSON files ship in `dist/mods/`; TypeScript plugins require a rebuild. Deployment packaging includes both. The complete Polish walkthrough, API examples, load-order rules and limitations are in **[docs/modding.md](docs/modding.md)**.

Save versions **10–12** lock the mod IDs, versions, content fingerprints and order. Missing/changed mods stop loading before inventory sanitation can discard unknown items. Older vanilla saves still migrate with an empty mod profile. Automatic migration between mod profiles, live switching, ZIP installation, custom model loading and new terrain generators are not implemented. API 1 supports existing equipment models, authored building templates/openings/hinges/climb routes, fishing and water profiles, and animal/weather overrides. Registry changes validate together before commit, and failed runtime hooks are isolated.

**Validation:** 217 tests pass, including 15 mod-loader/API tests and all existing tests. TypeScript and production build pass. Browser WebGPU inspection confirmed two active example mods, added crafting recipes and overridden crafting times without console errors. Default configuration was restored to no mods after inspection.

## Versioned geography, biomes and exploration

**Saved seeds keep their terrain.** A `WorldGenerator` interface and `TerrainGenerator` facade select either the preserved `LegacyTerrainGenerator` (**version 1**) or `ContinentalGenerator` (**version 2**). Existing saves from Stages 3–8 stay on version 1. New, previously unused seeds default to version 2; for example, open `/?seed=terra-v2-01` or enter an unused seed in Settings → Generation → Load / create seed. Reopening an existing seed never upgrades its terrain. The startup screen's seed is not evidence of a new world if that seed already has local progress.

Save version 7 persists generator version and the chunk size, near resolution, height/sea level, noise parameters and vegetation density. Those geometry/placement controls are read-only after world creation, while view distance, detail distance, fog and debug visualization remain adjustable. The generator samples a configuration snapshot. Resetting progress retains the world's generator version. There is no automatic terrain conversion and no relocation/deletion of saved buildings.

Historical saves did not store generation knobs. Legacy migration uses the original defaults and infers chunk size from resource IDs where available. A save with mixed grids, or grounded foundations that clearly disagree with that terrain, is refused **before writing the migration**; its original custom settings must be recovered rather than guessing new terrain under a base. Unknown metadata versions also stop loading without replacing the save. Last safe, dry player coordinates now restore through the usual physical spawn validation; older saves without this field retain their deterministic starting search.

Version 2 combines warped continentalness, erosion-like flattening, elongated ridge/uplift fields, valleys, rolling hills, coastal plains and smooth terrace/plateau shaping. All samples use world coordinates. No expensive hydraulic erosion simulation runs per visible chunk. Macroregions span **1,536 m** and describe geographic identity, dominant landform, climate, elevation, biome tendencies and drainage edges/lakes. Their descriptors use a 24-entry LRU cache per generator. Regional drainage nodes use a separate bounded 8,192-entry cache; cache eviction recomputes coordinate-derived data rather than changing the result.

Rivers use an eight-neighbor downhill drainage graph on a **192 m lattice**, with deterministic rainfall accumulation over a fixed five-edge upstream horizon. Tributaries join the same downstream node; strictly descending edges cannot cycle. Channels meander between graph nodes, vary in width with catchment flow and carve beds/banks into the terrain height function. Terminal depressions produce level lakes, from ponds to lakes roughly a few hundred meters across, with irregular shorelines. Incoming river surfaces flatten to the lake level at the shoreline. Low, moist banks create marsh/wetland context and reed habitat. The algorithm deliberately treats enclosed basins as valid lake outlets; it does not simulate lake overflow, changing water volume, waterfalls or full continental flow accumulation.

Inland water is clipped against the carved terrain on a **32 × 32** grid per chunk at every terrain LOD. Water color/ripples use shared Three.js node materials; lake levels stay flat and river levels follow the downhill profile. Ocean water retains the existing moving horizon plane. Water bodies add no collision barriers: characters can walk on shallow beds, become wet, fill flasks nearby and are prevented from spawning underwater. Swimming and buoyancy remain unimplemented.

| Region / biome    | Geographic context and vegetation                                     |
| ----------------- | --------------------------------------------------------------------- |
| Temperate forest  | Moist temperate lowlands; oak, birch, pine, bushes and forest food    |
| Dense pine forest | Cooler moist regions; dense conifers and young/mature variants        |
| Grassland         | Open rolling terrain; grass clusters, shrubs, flowers and berries     |
| Autumn forest     | Cooler temperate transition; warm-colored deciduous canopies          |
| Desert            | Warm, dry macroclimate; sparse dead trees and rocks                   |
| Rocky highlands   | Elevated or steep terrain; rock/gravel blends and sparse vegetation   |
| Snowy mountains   | High, cold ridges; snow surfaces and sparse snow-tinted conifers      |
| Tundra            | Cold open regions; low shrubs, sparse grass and dead trees            |
| Swamp             | Moist low river/lake banks; reeds, shrubs and marsh coloring          |
| Coastal beach     | Gentle sandy shorelines, shallows and steeper rocky coast transitions |

Biome weights depend on temperature, moisture, elevation, slope and nearby water; climate includes broad latitude bands and domain-warped geography. Colors blend grass, forest soil/dirt, sand, exposed rock, snow, mud and gravel. Shared TSL world-space grain adds close-range variation without WebGL-only shaders or downloaded textures. The existing WebGL 2 fallback remains supported by node materials.

Version 2 vegetation uses separate deterministic candidate streams and stable indices. Tree species and age/scale variants, fallen harvestable logs, shrubs, grass clusters, flowers, reeds, dead trees and snow-tinted conifers share procedural geometry/materials and instanced batches. Species are grouped into a small fixed set of batches rather than individual draw calls. Underwater/steep tree candidates are rejected, and chunk attachment filters details inside saved structures without reindexing the remaining objects. Filtering uses the same detail list for rendering and Rapier resources. New IDs use `r2:`, `f2:` and `a2:` prefixes; version 1 retains `r1:`, `f1:` and `a1:` identities and RNG order.

Rapier terrain uses the **same vertex/index buffers** as the visible near terrain. New wildlife placement/movement checks local water and physical terrain height; climate-specific spawn rules cover the expanded biomes. Construction checks water at each footprint sample, temperature uses version 2 climate, and river/lake shores can fill dirty-water flasks. Terrain skirts are visual only. Near/far replacements keep the old representation until data is ready and geomorph over 350 ms outside the active physics neighborhood, capped at four simultaneous morphs. Entering the collision neighborhood completes the morph immediately. Vegetation uses a shared distance fade before the full-detail boundary.

**Development only: Settings → World exploration** shows generator version, current biome/macroregion, climate temperature/moisture, elevation, active chunks, last worker generation time, queue length, cached macroregions and an approximate mesh-buffer memory total. Toggle the drainage graph, categorical biome colors, terrain wireframe and near/far LOD colors. **Open overhead biome map** creates a 128 × 128 preview spanning 3/6/12 km in a separate worker; closing or replacing it cancels that worker. The drainage overlay shows the regional graph, and the map is a coarse geographic preview, not a collision/navigation map. Buffer memory is an estimate, not total browser/GPU memory.

Terrain generation retains two workers, near-player priority, epoch-based stale-result rejection, bounded ready queues and one chunk attachment per frame. A horizon job can be preempted when required player collision chunks are missing; worker failures have a bounded restart budget. Caches stay scoped to a generator/seed, and LOD changes reuse the worker's geographic cache. These controls target responsive streaming and bounded memory. **No 60 FPS guarantee or long-distance gameplay benchmark is claimed.** Initial spawn search, collider creation and mesh uploads still involve main-thread work; very distant coordinates remain subject to floating-point limits without origin rebasing.

**Stage 9 validation:** TypeScript and production build are checked with `npm run build`. Tests were neither added nor run, following the standing request. Browser appearance, river/LOD transitions and long-distance frame-time behavior have not been gameplay-tested in this change.

## Render distance and performance controls

**Settings → Rendering** separates the visible terrain horizon from the expensive gameplay/detail radius. Defaults are **Render distance 8** (about 1,024 m with 128 m chunks) and **Full detail distance 3** (about 384 m). View distance goes up to 16 chunks; full detail goes from 2 to 6, capped by the chosen view distance. Use **Balanced long view** to restore the 8/3 preset.

Full-detail chunks retain the original terrain resolution, vegetation, resource identities and physics data. Far chunks normally use **16 × 16** terrain segments. Version 2 chunks with inland water use at least **32 × 32** to retain narrow riverbeds beneath the water surface. Far chunks skip vegetation and include an inland water mesh only where needed. Visual skirts hide cracks between different grid resolutions. The previous representation remains visible until its replacement is ready, and only one replacement attaches per frame. Player collision/spawn support keeps its full-detail 3×3 neighborhood, including in debug flight. A longer horizon does not increase animal simulation range; building visibility follows the full-detail radius. The far horizon intentionally omits vegetation, harvestable resources and detailed structures.

**Auto render scale** slowly adjusts image resolution toward **Target FPS** (30/45/60), with averaging and cooldowns to avoid rapid changes. **Max render scale** sets the upper bound (50–100% of the existing device-pixel-ratio cap); automatic mode can reduce it to 60%, or the chosen maximum if lower. **Current scale** and **Recent frame time** show what it is doing. Disable auto mode for a fixed scale. Graphics choices are stored locally in the browser, separately from world saves.

For more distance, start at **8–10 view / 3 detail / auto 60 FPS**. On slower hardware, use **2 detail** or a lower maximum render scale. Distant terrain still costs memory and draw calls, and resolution scaling mainly helps GPU pixel cost; it cannot guarantee an FPS floor when CPU/AI/streaming is the bottleneck. No new hardware performance benchmark was run. TypeScript/production build validation is separate from FPS measurement; tests remain skipped as requested.

## Docker and deployment

```sh
docker compose up -d --build
# Production build at http://localhost:8080
```

Pushes to **`master`** build a production image in GitHub Actions, publish it to GHCR and deploy its immutable digest on a self-hosted **`terra-deploy`** runner on your Proxmox Docker VM. The optional `tunnel` Compose profile runs Cloudflare Tunnel with a host-side token file. Health checks, failed-deployment rollback, asset caching and resource/log limits are included. There is no development server in the runtime image, and the workflow does not run tests.

One-time VM, runner and Cloudflare setup: **[deployment guide](docs/deployment.md)**. Keep production env/token files on the VM, outside Git.

## Controls

| Input                                 | Action                                                                                                                                |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| WASD / mouse                          | Walk / look; RMB drag if Pointer Lock is refused                                                                                      |
| Space / Shift / C                     | Jump / sprint / crouch (hold C)                                                                                                       |
| LMB / hold LMB                        | Melee attack / repeat; harvest resources or carcasses within equipped weapon reach                                                    |
| Hold / release LMB with bow           | Draw / fire; releasing before 0.15 s cancels without spending an arrow                                                                |
| Hold RMB with compatible melee weapon | Block frontal melee hits                                                                                                              |
| Left Alt + WASD                       | Dodge in that direction; without WASD, dodge forward                                                                                  |
| 1–6, including numpad                 | Select hotbar slot and equip its item                                                                                                 |
| Tab                                   | Open/close inventory, including from the overview                                                                                     |
| B                                     | Enter/exit building mode; an equipped box, campfire, sleeping bag or torch preselects its placement                                   |
| LMB / R / wheel in building mode      | Place once / rotate (also available as a button) / cycle pieces                                                                       |
| PageUp / PageDown, or Shift + wheel   | Raise / lower a free foundation by 10 cm (up to +60 cm); snapped foundations keep their neighbour’s height                            |
| RMB / Escape in building mode         | Cancel placement and leave building mode                                                                                              |
| V in building mode                    | Toggle demolition; LMB reviews the target and dependent collapse                                                                      |
| Escape                                | Dismiss the current confirmation, close inventory/storage, exit building, or release gameplay input                                   |
| E                                     | Open/close a door, open storage/death loot, manage a campfire, harvest a carcass, gather food, bind a sleeping bag, or use the beacon |
| F3 (development only)                 | Developer flight; return to the saved player position                                                                                 |
| F9 / F10                              | Compact performance HUD / full Performance DevTools                                                                                   |
| RMB / F in gameplay                   | Use selected food/water; F also fills an empty flask near water (change Use key in Settings → Controls)                               |
| Use item in inventory                 | Consume the chosen stack, including a stack held on the cursor                                                                        |
| LMB in inventory                      | Pick up / place / merge / swap a stack                                                                                                |
| RMB in inventory                      | Pick up half a stack / place one from the held stack                                                                                  |
| Shift + click                         | Quick-transfer pack ↔ hotbar, or player ↔ open storage                                                                                |
| Drag a slot onto another              | Move / merge / swap without picking up a cursor stack                                                                                 |

The inventory also supports explicit transfer amounts, equipment shortcuts, item details, hover tooltips and a confirmed **Drop…** action. The confirmed Drop action removes items permanently; death loot is recovered from a persistent world container. Opening the pack immediately clears movement input and disables harvesting/interactions. Closing resumes play immediately. Escape waits until key release before reattempting Pointer Lock, keeping RMB fallback active if the browser refuses capture; it does not open the overview. Escape dismisses a drop confirmation before closing the pack.

## Survival, food and the passing day

A day lasts **40 real minutes**, starting at 09:00. Sun direction, sky/fog colors and ambient light transition smoothly; night remains navigable. Hunger lasts about **30 real minutes** at rest and thirst about **20**. Movement/jumping spend extra food; sprinting increases water use. Empty hunger damages health at 0.6/s, empty thirst at 1/s. Healthy, hydrated players regenerate slowly; resting near a fire inside an enclosed shelter doubles regeneration. Stamina recovery reflects active conditions.

Biome, altitude and hour determine air temperature. Deserts have a larger day/night swing. Body temperature changes gradually; wetness increases cold exposure. Below 36 °C you become cold; below 35 °C freezing causes damage. Above 38.5 °C overheating also harms you. Water raises wetness; dry air, shelter and fire dry the player. This stage has no swimming, weather or drowning simulation.

Berry bushes, mushrooms and edible greens use an independent seeded vegetation stream, stable `f1:` IDs and instanced procedural meshes. Look at a plant within 3 m and press **E**. Berries restore 8 hunger/4 thirst; greens 10/2; raw mushrooms 12 hunger with food poisoning; cooked mushrooms restore 28 safely. Berries/greens regrow after one game day, mushrooms after 1.5 days. Full inventory prevents collection without removing the plant.

Select a consumable and **RMB / F**, or choose **Use item** in the pack. Use takes 0.85 seconds, displays progress and commits the stat change with exactly one item or charge. Rapid input does not queue duplicate uses. Moving/reserving the item cancels completion. Water flasks hold three charges: clean water restores 35 thirst/drink; dirty water restores 25 but causes food poisoning. Poisoning damages health slightly and doubles thirst drain for a limited duration; repeats refresh duration without stacking. Empty flasks can be refilled near water with the configurable keyboard Use action. RMB drag continues to serve the Pointer Lock fallback.

Craft a campfire, place with **B**, then **E** to manage it. Add wood, light/extinguish, cook a mushroom or boil a dirty-water flask. One wood provides **30 game minutes** of fuel; cooking takes **6 game minutes**. An unlit fire pauses cooking. Cancel returns the actual input; collect transfers the completed item only when pack space exists. Boiling preserves the flask's remaining charges. Occupied fires cannot be demolished. Active fires provide warmth with a 6 m distance falloff; visuals retain the four-light limit.

A supported roof or upper floor plus enclosing wall probes provide **Sheltered**. Open doors/doorways break enclosure; a lone roof does not count. Shelter checks use nearby building cells and cache until movement or building changes. Active effects appear as compact HUD badges with descriptions, with more detail in the pack.

At zero health, movement, gathering, crafting and construction stop. Craft reservations are released, and all 40 carried slots (including the cursor and three worn armor pieces) move once into a persistent **lost belongings** bag. The bag, cleared pack and death state share the same IndexedDB record. Respawn with the death-screen button, return to the recorded coordinates and press **E** to recover items through the regular container UI. Older death bags retain their remaining loot. After the last item is safely collected, the empty bag disappears automatically and its dialog closes. A last stack held on the cursor keeps the bag available until it is stowed or returned; existing empty bags are cleaned up when loading the world. Empty death bags disappear automatically after their final stack is collected. A death below the terrain uses the last safe ground location for recoverable loot.

Craft a **sleeping bag** from 20 fiber + 2 fiber rope, place it with B, and press E to bind it. Respawn tries nearby clear capsule positions, including upper floors. A missing, unsupported or obstructed bag falls back to a safe starting point. Respawn resets health/stamina to 100, hunger/thirst to 75, body temperature to 37 °C and clears wetness/effects.

**World simulation pauses while closed, hidden, in the overview, dead, loading or in debug flight.** It continues in the pack, storage, campfire and build interfaces during play. Both the game clock and active real-time crafting clock persist per seed. Refresh does not advance needs, fire fuel, cooking, effect durations or regrowth. Pending consumption is canceled on reload. Simulation is separate from rendering and uses elapsed active time; food sensors refresh twice per second near the player, while vegetation remains instanced.

Tuning data lives in `src/survival/SurvivalService.ts` (`survivalConfig`, `FOOD`), `ConsumableEffects.ts`, `CookingRecipes.ts` and `StatusEffects.ts`. In development only, **Settings → Survival workshop** exposes needs/temperature, time speed/hour, day/needs durations, kill/respawn, food grants, nearby food spawning, effects and a needs-drain toggle. Production builds omit these controls and disable debug flight.

## Wildlife, AI and hunting

| Species | Health | Walk / run (m/s) | Base detection | Behavior                                                                                     |
| ------- | -----: | ---------------: | -------------: | -------------------------------------------------------------------------------------------- |
| Deer    |     60 |          1.8 / 7 |           18 m | Grazes and wanders; alerts and flees from players and wolves                                 |
| Boar    |    100 |          1.5 / 6 |           12 m | Defends itself when hit or approached within 4.5 m; badly wounded boars flee                 |
| Wolf    |     80 |          2 / 7.5 |           25 m | Patrols, alerts, chases and attacks players or passive animals; returns home after giving up |
| Rabbit  |     20 |          1.5 / 5 |           12 m | Wanders and flees; small physical body and hopping animation                                 |

Species statistics, allowed states, population density, loot and timers live in **`src/wildlife/AnimalRegistry.ts`**. Each animal runs a reusable finite state machine; meshes and animations do not make gameplay decisions. Perception considers range, facing, solid line of sight, crouching, movement noise and recent damage. Sprinting is more noticeable than walking, and crouching reduces detection. Being hit immediately sets a threat, even outside the normal view cone. Wolves also hunt deer and rabbits; there is no global ecosystem simulation.

**Hostile animals give up.** Wolves and boars remember the last observed target position, rather than tracking it through walls. Default pursuit ends after **6 seconds without detection**, **25 seconds of pursuit**, **90 m from the spawn origin**, or **4 seconds stuck**. The AI clears its target, returns toward its home area and applies a reacquisition grace period. The player dying also clears pursuit. Wolves use a dedicated Return state; boars use a retreating Wander goal. A blocked return eventually falls back to idle/wandering instead of running forever.

Movement uses terrain heights, slope/water checks, short swept obstacle probes and Rapier character-controller collision resolution. Animals steer around trees, rocks and structures. If local steering cannot make progress, a **bounded local A*** search finds a short detour: a 1.5 m grid, a 15 m search radius and at most 140 expanded nodes by default. Searches are staggered to at most one every 0.3 active seconds across the population. Paths invalidate when construction changes, and blocked movement can request another route. This handles simple walls/buildings; it is not a global navmesh. Closed rooms, cliffs and long mazes can remain unreachable, in which case predators stop pursuing.

Procedural candidates use a separate seeded stream and stable **`a1:`** IDs. Deer prefer forest/grassland, boars forest, wolves forest/mountains and rabbits grassland. Water, steep ground, solid obstructions, player buildings and overlapping animals reject a spawn. New animals avoid appearing right beside the player and defer close spawns in the forward view. Existing runtime positions restore separately from deterministic origins, including animals that crossed their original chunk boundary.

The default cap is **40 active animals**, with a **160 m activation radius** and **205 m sleep boundary** to avoid repeated loading at an edge. Density varies with biome and suitable terrain; the cap is not a guaranteed population in barren areas. Nearby AI thinks at 5 Hz, distant AI at 1 Hz; attack timing advances at 20 Hz, while perception remains separately throttled. Physical movement runs at 20 Hz nearby, 10 Hz beyond 70 m and 5 Hz beyond 120 m, with visual interpolation. Nearby-animal and sleeping-record queries use spatial cells. Rendering uses three shared instanced batches per species (body, head, legs), procedural idle/graze/run/attack/hit/death animation, and slower distant animation updates. Sleeping animals keep their saved position/health and pause AI. Audio uses limited positional Web Audio fallbacks after a user gesture; no external sound assets are required.

Aim at an animal and hold **LMB** within the equipped weapon's reach. Animation-timed attacks share harvesting's active window; one swing can hit only one target. Hands deal 6 base damage, stone axes 18, stone pickaxes 14 and wooden clubs 22, before location multipliers. Tools lose their normal per-hit durability. Animals flash/react to hits and receive a short collision-constrained knockback. A hostile attack has a windup and cooldown, rechecks distance/line of sight at impact, and uses the existing player health/death flow. Taking damage interrupts consumption and delays health regeneration for six seconds.

A dead animal leaves a harvestable carcass, identified by its persistent spawn record and generation (`a1:…:carcass:generation`). Harvest commands verify this identity as well as the unharvested flag. Press **E** or **LMB** to collect the full species-specific loot:

| Carcass | Loot                            |
| ------- | ------------------------------- |
| Deer    | 4 raw meat + 2 deer hide        |
| Boar    | 3 raw meat + 2 leather          |
| Wolf    | 2 raw meat + 1 wolf pelt        |
| Rabbit  | 1 small raw meat + 1 rabbit fur |

A full pack refuses the complete harvest without changing the carcass. Inventory grants and the harvested flag commit together, so reloading cannot grant the same carcass twice. Unharvested carcasses expire after **3 game hours** (5 active real minutes at the default clock). Hunted animals can respawn after **2 game days** (80 active real minutes), only when the spawn position is safe. Refresh and chunk reload do not bypass either timer. Old saves migrate without resetting previous progress; normal movement checkpoints with survival saves, while damage/death/harvest request an immediate coherent save. Offline time remains paused.

At a campfire, **Raw meat → Cooked meat** takes 8 game minutes and **Small raw meat → Cooked small meat** takes 4. Both use the same fuel, item escrow, cancellation and output collection path as mushrooms/water. Cooked meat restores 45 hunger, cooked small meat 25. Raw versions restore 15/8 hunger but cause temporary food poisoning. Boar leather, deer hides and rabbit fur now feed the leather armor recipes; wolf pelts remain available for future equipment.

Development builds add **Settings → Wildlife & navigation**: spawn a selected species safely ahead, remove nearby animals, toggle AI, change density/cap/radius, visualize perception/ranges/states/goals/paths/collision bodies, and read active count plus average AI/navigation tick cost. Visualizations allocate/update only while enabled and are omitted from production setup. These counters are diagnostics, not a hardware-independent performance guarantee.

**Stage 7 validation:** `npm run build` runs TypeScript checking and the production build. Tests were deliberately neither added nor run, per the request. Navigation, combat and frame-time behavior have not been browser-tested in this change.

## Inventory & station workspaces

**TAB** opens a forest-green inventory workspace with equipment, live survival bars, square backpack slots, quick access and searchable hand-crafting recipes. Station-only recipes appear at their station. Recipe details show reservation-aware material counts, quantity controls and the existing crafting queue. **ESC** closes the active workspace; splitting stacks, drag-and-drop and Shift-click transfers retain their existing behavior.

Interacting with a station opens a dedicated workspace with the same player inventory, recipe/result preview, labeled input/output slots, production fuel where supported, queue controls and station upgrades. Repair compares current and restored durability and uses the existing immediate repair operation; it does not invent a repair timer or fuel requirement. Equipment currently supports head, chest and legs. The character panel uses a lightweight equipment diagram rather than a second animated 3D renderer. Layouts scroll inside the modal on small screens.

Implementation and verification: [Inventory workspace notes](docs/inventory-workspaces.md).

## Combat, weapons and armor

Fired wooden and stone arrows have a **5% chance of breaking** (rolled once on release). Surviving arrows remain as visible shaft/head/fletching meshes at their first collision with terrain, structures or animals, oriented along the impact direction. Aim at an arrow and press **E** to collect it directly without opening a loot window. Full inventories leave the arrow in place. Arrow pickups persist and disappear atomically when collected; multiplayer recovery and break rolls are server-authoritative. Projectiles that expire without hitting loaded geometry are not recoverable; in-flight positions are not saved.

**LMB** starts a melee swing; holding repeats after recovery. All melee and arrow hit detection runs in the **60 Hz physics loop**, independent of render FPS. Weapons have windup, active and recovery phases; switching items cancels the action while retaining its cooldown. Inventory, container/campfire UI, building mode, pause, flight, death and world changes cancel player attacks and bow draws without firing. Fired arrows continue while the inventory is open; the world pause freezes them.

| Weapon        | Base damage / type                      | Reach              | Stamina                   | Full attack / durability    |
| ------------- | --------------------------------------- | ------------------ | ------------------------- | --------------------------- |
| Hands         | 6 blunt                                 | 2.25 m             | 3                         | 0.65 s / unlimited          |
| Wooden Club   | 22 blunt                                | 2.6 m              | 7                         | 0.66 s / 60 hits            |
| Stone Axe     | 18 slashing                             | 2.7 m              | 8                         | 0.60 s / 80 hits            |
| Stone Pickaxe | 14 piercing                             | 2.7 m              | 8                         | 0.64 s / 100 hits           |
| Stone Spear   | 24 piercing                             | 3.6 m              | 9                         | 0.73 s / 100 hits           |
| Iron Sword    | 32 slashing                             | 2.9 m              | 10                        | 0.60 s / 200 hits           |
| Wooden Bow    | 28 piercing before arrow/draw modifiers | 150 m aiming query | 10 per shot + 4/s drawing | 0.45 s recovery / 100 shots |

Melee samples a forward arc and sweeps the weapon tip during the active phase. Solid geometry blocks contact; a second eye-to-contact check prevents side sweeps reaching around walls. Simplified oriented head, torso and limb volumes adapt to each species. Relative-motion sweeps account for animals moving between physics ticks. Damage events carry attacker/target IDs, weapon, damage type, location, impact/source positions, simulation tick and a unique attack ID; the shared damage service rejects duplicate target hits. Headshots multiply damage by **2**, torso hits by **1**, limbs by **0.7**, then defenses apply. Resource hits keep their existing progressive yield and atomic capacity/tool-wear rules, with reach capped by both harvesting and the weapon.

**RMB** blocks with club, axe, spear or sword inside a 120-degree frontal cone. Successful blocks reduce melee damage to 20% and cost max(8, base damage × 0.75) stamina. Insufficient stamina breaks the guard for 0.85 s and the hit deals normal damage. Rear attacks and projectiles bypass this guard. **Left Alt** dodges for 0.30 s at 11 m/s, costs 22 stamina and has a 1.15 s cooldown. Its configurable invulnerability window is 0.045–0.20 s. The character controller resolves the dash against terrain, walls and animals.

With a bow equipped, hold **LMB** to draw over 1.2 s, then release. Projectile speed scales from 18 to 48 m/s, and damage from 40% to 100% of the bow's base damage. Stone arrows are selected before wooden arrows; their damage multipliers are 1.25 and 0.85. Ammo and bow durability commit only when a shot can spawn. Short/canceled draws, empty ammo, insufficient stamina and a full projectile pool spend no arrow. Arrows use gravity, segment sweeps against terrain/structures/animal hitboxes, a 10 s lifetime and a pool of 24 visual projectiles; they add no rigid bodies and are not saved. Impacted arrows disappear rather than becoming recoverable ammunition.

In **Tab → Armor**, drag a piece into its matching slot or select it and press **Equip**. Equip again from a worn slot to remove it to the pack. Each piece has its own UID, durability and type-dependent reduction; the armor summary shows slashing reduction by body location. Blunt/slashing/piercing reduction is 12/25/18% for the hood, 20/30/22% for the chestpiece and 15/25/18% for pants. Only the armor covering a hit location reduces that hit and wears; successful damage removes at least one durability, with additional wear for larger hits. Broken pieces are removed. Equipment, durability and health persist together, and worn armor moves into the death bag on death.

| Recipe             | Obtainable ingredients               | Output / time |
| ------------------ | ------------------------------------ | ------------- |
| Stone Spear        | 8 wood, 5 stone, 1 fiber rope        | 1 / 4 s       |
| Wooden Bow         | 12 wood, 3 fiber rope                | 1 / 6 s       |
| Wooden Arrows      | 2 wood, 1 fiber                      | 5 / 2 s       |
| Stone Arrows       | 2 wood, 2 stone, 1 fiber             | 5 / 3 s       |
| Leather Hood       | 2 leather, 1 rabbit fur, 5 fiber     | 1 / 4 s       |
| Leather Chestpiece | 5 leather, 2 deer hide, 2 fiber rope | 1 / 6 s       |
| Leather Pants      | 3 leather, 1 deer hide, 1 fiber rope | 1 / 5 s       |

Iron Sword is available only through development **Settings → Combat workshop → Grant combat equipment**; it has no inaccessible iron recipe. The workshop also exposes attack sweep visualization and block/dodge tuning. Weapon timing, range, stamina and damage live in `src/combat/WeaponRegistry.ts`; durability and armor definitions live in `src/items/ItemRegistry.ts`. `CombatTypes.ts` contains location multipliers and defense defaults; `ProjectileSystem.config` controls capacity, lifetime and gravity.

Wolves raise their head during windup and strike at a locked target position; boars brace, then charge toward a remembered point. Both can miss a sidestep/dodge, respect actual range and solid line of sight, react to knockback and retain their pursuit limits/cooldowns. Wolf bite height can hit a crouched player's head; a boar's low charge typically hits legs. Consumption is interrupted by a damaging hit.

Buildings take limited damage, with effectiveness varying by weapon and arrow type. Health appears on the target bar and persists. Destroyed supports recalculate the existing integrity graph and collapse unsupported descendants. Combat destruction gives no material refund; contents of affected storage boxes/campfires become persistent loot bags with their original UIDs. Loot bags themselves resist combat damage.

Feedback uses a hit-confirm crosshair, directional hurt indicator, target health bar, procedural audio with a shared six-voice limit, 48 pooled particles and 12 floating-number labels. **Settings → Combat** toggles camera shake and damage numbers; both preferences are saved per seed. Temporary effects, attack IDs and projectiles clear on respawn/world change. Hitboxes reuse buffers and avoid extra physics bodies; AI perception/pathfinding remain throttled. These limits reduce overhead but do not guarantee an FPS floor on every machine.

**Stage 8 validation:** `npm run build` checks TypeScript and builds production assets. Tests were not added or run, as requested. This stage has not been verified through browser gameplay or an FPS benchmark.

## Gathering and equipment

Fresh worlds begin with empty slots and bare hands. An empty selected hotbar slot always equips hands; selected resources/placeables cannot attack. **Settings → Resources & save → Grant developer tools** provides the three tools for testing; **Grant test supplies** provides crafting ingredients. These affect only the current seed. Migrated Stage 3 saves retain their existing tools and material balances.

| Equipped item | Tree damage | Rock damage | Bush damage | Cooldown | Durability |
| ------------- | ----------: | ----------: | ----------: | -------: | ---------: |
| Hands         |          12 |          10 |          20 |   0.65 s |  Unlimited |
| Stone Axe     |          40 |           8 |          30 |   0.60 s |    80 hits |
| Stone Pickaxe |          10 |          50 |          10 |   0.64 s |   100 hits |
| Wooden Club   |          16 |           4 |          15 |   0.66 s |    60 hits |

Trees have 120 health and yield 30 wood; rocks have 150 durability and yield 24 stone; fiber bushes have 40 health and yield 10 fiber. Progressive rewards sum to the exact total across mixed tools. Successful hits deduct one tool durability. Broken tools are removed, making hands immediately available in the emptied slot. Misses and capacity-rejected hits do not wear tools or damage resources. A full pack rejects the entire hit rather than losing rewards.

The selected axe, pickaxe, club, spear, sword or bow appears in first person, with idle pose, movement sway, switching and combat animations. These visuals do not participate in world collision or targeting.

Untouched trees, rocks and bushes remain instanced. Center raycasts resolve the resource ID and Rapier prevents harvesting through solids. Hits modify only the target matrices; depletion removes its collider and hides the instance. Eight pooled falling trees and 128 instanced fragments provide lightweight feedback without debris rigid bodies. No complete chunk is rebuilt per hit.

## Inventory and crafting

The pack has 30 main slots in a 6 × 5 grid, six hotbar slots and three dedicated armor slots. A separate cursor slot preserves carried stacks. Wood/fiber stack to 200, stone to 100, rope to 50 and camp items to five. Durability tools are non-stackable instances. Every instance has a saved UID, quantity, optional durability and future metadata. Item definitions and instances are separate. Weight is descriptive only.

| Recipe             | Ingredients       | Time per item |
| ------------------ | ----------------- | ------------: |
| Stone Axe          | 5 Wood + 5 Stone  |           3 s |
| Stone Pickaxe      | 5 Wood + 8 Stone  |           4 s |
| Wooden Club        | 8 Wood            |           2 s |
| Campfire           | 10 Stone + 5 Wood |           5 s |
| Wooden Storage Box | 20 Wood           |           5 s |
| Fiber Rope         | 5 Fiber           |           2 s |

Basic recipes work by hand; advanced recipes require the appropriate placed station and unlocked technology (see Stage 13 below). Search/filter recipes, choose 1–10 items per job, and queue up to eight jobs. Jobs execute serially using saved active-play time; offline and overview time do not advance the queue. Crafted campfires and storage boxes can be placed with B, then interacted with using E.

Ingredients remain in their slots but are **reserved** while crafting. Their available amount excludes reservations; reserved slots cannot move, drop or receive harvest stacks. Output capacity is reserved too. A job can use an ingredient slot that it consumes completely. Canceling releases reservations and reschedules later jobs; it never creates a refund item. Completion consumes inputs, inserts outputs and removes completed jobs atomically. Completed jobs cannot be canceled/refunded. The queue panel shows time remaining and cancellation controls.

## Building a homestead

Press **B**, aim at level dry ground, and place a foundation. Walls and doorways also snap directly to the sides and tops of existing walls/doorways. Aim at an edge to attach another foundation, wall or doorway; R selects a different authored connector/orientation. Aim at the top of a wall or pillar for an upper floor, or at a wall top for a roof. Stairs attach to a deck edge and expose an upper landing socket. Doors attach only to doorway openings. Green previews are valid; red previews explain their rejected terrain, support, range, collision or cost condition. The anchor must be within 6 m. Building mode disables gathering and E interactions.

| Piece                  | Cost             | Dimensions / purpose                                   |
| ---------------------- | ---------------- | ------------------------------------------------------ |
| Square foundation      | 30 Wood          | 3 × 3 m deck, terrain anchored                         |
| Triangle foundation    | 20 Wood          | Equilateral, 3 m edges                                 |
| Wooden wall / doorway  | 15 Wood          | 3 × 3 m, doorway has a clear 1.6 m opening             |
| Wooden door            | 10 Wood          | Hinged, E interaction, saved state                     |
| Floor / hipped roof    | 20 Wood          | 3 × 3 m, supported upper construction                  |
| Stairs                 | 25 Wood          | 3 m rise, twelve visible treads                        |
| Pillar                 | 8 Wood           | 3 m corner support                                     |
| Storage box / campfire | One crafted item | Place on level ground or fully within a supported deck |

Every piece uses cached procedural planks, beams and structural details. Solids use simplified static Rapier shapes. Stairs use a **thin sloping collision surface** over their treads and two stringers, leaving space underneath. Doorway frames preserve their opening. Doors animate their collider with the hinge and check the swept arc before toggling.

Storage uses the same item instances, cursor, stack rules, durability and metadata as the player pack. Each box has **18 slots**. LMB picks/places, RMB takes half or places one, Shift + click transfers across, and dragging moves/swaps stacks. Closing returns a held stack to a safe inventory or refuses to close when neither side can accept it. Container contents, player inventory and the global item UID allocator save together. Lit campfires use an instanced animated flame and share Stage 11's bounded nearby-light pool with torches and cave lights; fuel and cooking are managed through the E interaction panel.

**V** toggles demolition while building. Aim at a piece to see its health, then LMB opens a confirmation listing its refund and dependent collapse. Deliberate demolition refunds 50% of that piece's raw resources, rounded down; dependent pieces receive no refund. The entire operation is rejected if the refund cannot fit or any affected box is nonempty. Empty those boxes first. Removing a support walks explicit support links and removes dependent pieces without a remaining path to a terrain root; disconnected cycles provide no support. A pooled collapse animation gives visual feedback.

For a quick local check, **Settings → Building workshop → Grant building supplies** adds wood and two of each crafted placeable to the current seed. **Inspect clear building site** moves beside real loaded ground; **Complete nearest test shelter** fills a nearby square foundation with checked, resource-consuming wall/door/roof placements. Inspection buttons approach actual placed interactables. Ordinary play uses gathering and crafting.

## Local persistence

IndexedDB database `terra-world-mutations`, object store `worlds`, stores one **version 10** record per seed containing the locked mod profile and per-mod JSON state, versioned cave metadata, weather time/settings, sparse world mutations, inventory (including a carried cursor stack and worn armor), combat preferences, generator metadata and immutable terrain parameters, the last safe surface or underground player position, selected hotbar slot, crafting jobs, placed buildings, survival state (needs, effects, two clocks, food regrowth, fuel/cooking, death and respawn binding), and wildlife records. Animal records hold stable spawn IDs, species, origin/runtime position, health, death/harvest flags, carcass expiry, generation and respawn time. Building records contain stable IDs, transforms, explicit support/socket links, health, door state, campfire state and container contents. Cave metadata stores generator version, reserved/activated regions and stable dungeon-container identities; ores use the existing resource mutations, and placed torches use building records. No cave mesh buffers or transient particles are saved. There are no duplicate resource counters in the save: HUD quantities derive from inventory. Terrain and untouched vegetation are regenerated.

Stage 13 saves use schema 11; schema 10 migrates with empty station/progression metadata, preserving inventory, structures and the mod profile. Stage 11 version 9 saves gain an empty mod profile. Older versions also migrate with no active mods; automatic migration between mod profiles is not supplied by API 1. Stage 10 version 8 saves receive cave generator version 1. Regions around existing buildings are reserved before generating entrances, preserving old bases and terrain parameters. Stage 9 version 7 saves additionally initialize weather from their active-play clock. Stage 8 version 6 saves retain generator version 1, existing equipment and combat preferences. Stage 7 version 5 saves also migrate, adding empty armor slots and default combat preferences. Stage 6 version 4 saves also migrate directly, preserving survival clocks, needs, buildings, inventory and cooking. Stage 5 version 3 inventory, buildings, storage and crafting reservations migrate without resetting progress. Existing active fires receive 30 game minutes of fuel once. Legacy wall-clock craft jobs are rebased onto active-play time without offline completion. Stage 4 version 2 inventory and queued jobs also migrate. Stage 3 version 1 balances migrate once into stacks; tools retain their hotbar positions and gain full durability. Very large legacy balances that exceed pack capacity are retained in an explicit saved recovery reserve, claimable through **Recover saved supplies** when space is available. They are not silently discarded. Unknown IDs, invalid quantities, duplicate instance UIDs and invalid crafting reservations are sanitized. Unsupported save/generator/cave versions and invalid generator metadata refuse to load without overwriting the saved world.

Ordinary slot/selection edits debounce for 200 ms. Harvesting, queue changes, completion, confirmed drops, construction, demolition, door/campfire state and container transfers request an immediate asynchronous flush. Inventory, jobs, damage, rewards, buildings and all container contents share one transaction boundary. Failed building saves retain the entire in-memory transaction and block further building/container edits until a successful retry; the previous durable record remains internally consistent. Hidden-page transitions, seed switches, inventory close and teardown also flush. On reload, jobs resume from saved active-play time; cooking retains its physical input/output item in the campfire container. Survival changes checkpoint every five active seconds and at visibility, seed-switch and teardown boundaries. Consumption, food collection, fire operations, death and respawn immediately flush a coherent record. Failed writes retain dirty state for retry; use **Save progress now** in Settings.

Regeneration and respawn preserve progress. **Reset saved world progress** asks for confirmation, clears only the current seed, including buildings and their contents, restores removed resources and returns the pack to its fresh empty state. Different browser profiles/origins/ports have separate saves. Use one active writer per seed: concurrent tabs are not merged. There is no remote backup or multiplayer authority. The repository adapter and domain services can be reused behind a future authoritative service, which must validate commands server-side.

## World and performance

The legacy terrain/biome/placement algorithms remain isolated for old worlds; version 2 uses separate noise and placement streams. Default settings are chunk size 128, near terrain resolution 64, render distance 8 and vegetation density 1. Deterministic candidate indices give resources stable version-scoped IDs across refreshes and streaming. Bushes remain non-solid vegetation.

Two workers generate terrain; ready results are bounded, one chunk attaches per frame and static vegetation retains stable instanced shader variants. Physics activates nearby chunk collision only. Harvest effects and held props are pooled/reused. The inventory builds its grid only on state changes, and only updates while open. Craft progress refreshes at 10 Hz. Buildings use one instanced draw batch per type, a 128 m spatial index and a nearby 3 × 3-cell physics region. Cached ghost geometry queries placement at 20 Hz; structural graph traversal and matrix uploads occur only on relevant changes. Door animation and pooled fire/collapse effects update independently. Hidden tabs skip rendering; crafting advances only through active simulation time.

Settings reports uncapped wall-clock FPS, P95/MAX frame intervals and >50 ms frames across the last 1200 samples. Pixel ratio is capped at 1.7. Local performance observations are documented, not hardware-independent guarantees. Native Pointer Lock still needs manual testing because browser automation refuses it. The distant terrain/detail split and adaptive resolution are implemented. Origin rebasing, swimming and buoyancy are not implemented.

## Validation and implementation records

**Stage 6 validation:** TypeScript and the production build were run. No tests were added or executed for Stage 6, as requested. The existing suite predates the changed survival/offline/campfire behavior and has not been revalidated for it.

The historical Stage 5 suite contains 137 unit/integration tests covering generation/physics, gathering, real IndexedDB saves, inventory conservation, slot operations, metadata/durability, all six recipes, reservation/capacity rules, cancellation, offline completion, migration and equipment. Separate deterministic 2000-operation pack and cross-container stress tests verify quantities and global unique IDs remain conserved. Building tests exercise real Rapier wall/door/stair traversal, support collapse, costs/refunds, blocked nonempty storage, migrations, save failures, refresh/seed isolation and streaming. A 500-structure fixture verifies cached batches, 500 active colliders, no rebuilds across 300 idle frames and complete cleanup. TypeScript checks include tests.

- [Stage 2: physical player](docs/stage-2.md)
- [Stage 3: gathering and mutations](docs/stage-3.md)
- [Stage 4: inventory, crafting and equipment](docs/stage-4.md)
- [Stage 5: modular building, containers and validation](docs/stage-5.md)
- [Previous performance audit](docs/performance-2026-10-18.md)

Building modules live in `src/building/`; container UI is `src/ui/ContainerUI.ts`, and shared atomic instance transfers are in `src/inventory/InventoryTransfers.ts`. Core survival modules: `src/items/ItemRegistry.ts`, `src/inventory/InventoryService.ts`, `src/crafting/CraftingService.ts`, `src/equipment/EquipmentService.ts`, `src/equipment/HeldItemRenderer.ts`, `src/ui/InventoryUI.ts` and the extended `src/persistence/WorldMutationStore.ts`. The existing `ItemDefinitions.ts` remains a compatibility entry point for harvesting.

## Stage 10: regional weather

Weather is an advected, seeded field on 1,536 m macroregions. Neighboring regions and 12-minute temporal keyframes blend continuously; local climate controls precipitation probability and temperature controls rain/snow. Durations vary with the crossing of moving fronts. Only 64 climate cells are cached. Sampling does not depend on loading order, FPS, or `Math.random()`. Weather time advances during active survival play (including inventory/building), pauses in the overview/menu and while closed, and is saved with inventory/buildings in the existing IndexedDB transaction. The simulation key includes seed, terrain generator version and weather version; original terrain identities remain intact. No particle positions or debug previews are saved.

The existing sky, sun, hemisphere lighting, terrain fog and TSL materials now respond to weather. Layered instanced cloud planes follow the same wind as rain, snow and shader-deformed foliage. Precipitation is limited to a 40 × 40 m area around the camera, uses reusable instance buffers, clips against supported roof/floor footprints, hides underwater, and produces up to 48 ground/roof splashes. Physics stays unchanged. Terrain and buildings darken and lose roughness in rain; gentle procedural puddle masks appear on nearly level lowland ground at High/Ultra. Upward surfaces receive snow without changing terrain geometry. A throttled 2 m roof-height mask reduces material wetness/snow beneath nearby roofs.

Survival uses the existing wetness, temperature, status effects, campfire heat and enclosure probes. A roof blocks most precipitation, enclosure reduces wind chill, and opening a doorway reduces enclosure protection. Storms lower passive animal activity and send unthreatened animals toward nearby roofs or vegetation cover, using their existing navigation and states. Combat, flight and pursuit priorities take precedence. Lightning uses deterministic regional event slots, an eight-second minimum flash spacing, a reused bolt/light, a short exposure adjustment, and thunder delayed by distance. **Reduced lightning flashes** disables visual flashes/bolts while retaining thunder. No lightning damage or fire is implemented.

**Controls:** Settings → **Weather & audio** offers quality, precipitation strength, rendering, reduced flashes, shared game volume and mute. Defaults: Medium, intensity 1, volume 70%. The small survival HUD reports condition, air temperature and wind in m/s. In development builds, **Weather workshop** previews all nine conditions, wind speed/direction, cloud cover, precipitation and snow coverage; `-1` means automatic. It also provides a 1–30× preview clock, cell map, region coordinates, manual lightning and **Clear previews**. These controls never change authoritative weather time/settings or serialize overrides; survival actions performed during a preview still affect ordinary gameplay progress. Turning off rendering keeps weather simulation and survival effects active.

| Quality | Maximum particles | Cloud planes | Surface effects                                  |
| ------- | ----------------: | -----------: | ------------------------------------------------ |
| Low     |               220 |           12 | Reduced wetness/snow and wind                    |
| Medium  |               650 |           24 | Wetness, snow, moderate wind                     |
| High    |             1,300 |           40 | Full surfaces, puddles, foliage wind             |
| Ultra   |             2,000 |           56 | Highest density; same bounded rendering approach |

Slow frames gradually reduce precipitation workload to 45% of the selected budget. Existing automatic render scaling remains available. Surface reconstruction is amortized over several frames and commits completed fields together with their origin. Clouds, particles, lightning and material graphs reuse resources; shader variants are warmed before play. This is compatible with the existing Three.js WebGPURenderer and its WebGL 2 backend; no extra reflection or volumetric pass is introduced. The WebGPU path was checked in the browser. WebGL 2 and sustained first-person movement performance still need device testing; a steady 60 FPS is not claimed from unit tests.

**Configuration/files:** `src/weather/WeatherState.ts` defines condition parameters, presets and persistent settings; `WeatherRegion.ts` defines cell size/cache bounds; `WeatherSimulation.ts` owns deterministic time/front/event sampling; `WindSystem.ts` defines gusts/chill. `WeatherManager.ts` connects the HUD, controls and world climate. Rendering/audio modules and shared TSL uniforms are under `src/weather/`. Gameplay hooks live in `src/survival/Environment.ts`, `SurvivalService.ts` and `src/wildlife/AnimalWorld.ts`. Save migration is in `src/persistence/WorldMutationStore.ts`.

**Audio and limits:** Rain/wind/forest beds and thunder are synthesized from seeded noise through Web Audio, using the existing gesture-unlocked context and shared volume. No external audio asset/license is needed; recorded natural ambience has not been supplied. Clouds are inexpensive layered puffs, not volumetrics. Wetness/snow visuals reconstruct a bounded six-minute weather history at 15-second intervals on a coarse, interpolated 512 m field: deterministic recovery/streaming is lightweight, but this is not an indefinite snowpack or a fluid/drainage simulation. Roof masks approximate surface exposure; precipitation uses exact roof footprints but coarse terrain heights, so some splashes can float on steep/irregular slopes. Cover-seeking animals can only use existing navigation; no indoor path planner was added.

**Ambient audio PoC:** Settings → **Ambient audio (PoC)** controls forest rustle, daytime bird-like calls, nighttime insect-like calls and a water noise bed near shorelines. Select **Forest day**, **Forest night** or **Shore**, then **Preview for 12 seconds** to audition without moving; **Stop preview** restores the actual environment. Click or press a key to unlock browser audio. The shared **Weather & audio → Game volume / Mute game audio** also controls ambience. Ambient enable/volume are device-local preferences (`terra-ambient-audio-v1`), separate from world saves. The shared weather renderer plays this PoC in single-player and multiplayer; preview controls currently live in the single-player settings. Storms suppress calls, shelter attenuates outdoor sounds, and the single-player underground/underwater weather exclusion suppresses this outdoor layer. Multiplayer currently shares playback but not these additional environment exclusions. Hidden tabs fade it out. Two reusable noise loops and at most two short stereo calls are used; environment sampling runs at 2 Hz and audio envelopes at 4 Hz. This is synthesized demonstration audio, not natural recordings or positional river emitters; no measured frame-time claim is made. Implementation: `src/weather/AmbientAudioSystem.ts`.

**Player footsteps:** Local movement in single-player and multiplayer now plays synthesized grass, sand, stone, snow, wood and shallow-water steps through the same game volume/mute bus. Cadence follows actual horizontal travel, with quieter crouching and a faster sprint rhythm; standing, blocked movement, ladders, swimming, flight, pauses and teleport jumps do not generate walking steps. A short downward physics ray runs only on a step, so building floors and cave ground take priority over surface biome classification. Building colliders currently use a wood timbre, and cave floors use stone; these are presentation approximations, not per-triangle physical materials. No remote-player footsteps or natural recorded samples are included yet. Implementation: `src/player/FootstepAudio.ts`. React settings have an independently loaded stylesheet at `src/ui/react/features/settings/settings-workspace.css`, including touch-sized controls.

**Validation:** `npm test` passes 162 unit/integration tests (137 existing plus 25 weather tests). `npm run build` includes TypeScript checks and succeeds. New coverage includes deterministic weather/front continuity, climates, rain/snow, wind, 30/60/144 FPS clocks, reload/legacy migration, seed/version isolation, wetting/melt history, real roof/door/campfire integration, cold exposure, wildlife goal priorities, lightning/thunder/accessibility, bounded quality/caches/particle buffers, unloaded terrain, underwater suppression and resource cleanup. Historical fixtures now explicitly select legacy generator v1 where their expected layouts require it; production generation retains its default v2. Pure chunk results no longer include nondeterministic worker timing, which remains in streaming diagnostics. Flat height-scale guards and transactional reset failure handling were also corrected.

![Stage 10 blizzard preview with snow coverage and the weather/survival HUD](docs/stage-10-weather.jpg)

## Stage 11: caves and abandoned mines

The heightmap remains the surface generator. A separate seeded cave graph and sparse SDF layer generate tunnels, chambers, shafts, branches and dead ends inside **512 m underground regions**. A dedicated worker extracts an indexed marching-tetrahedra mesh; Rapier uses that same mesh. Entrance triangles are removed from both surface rendering and collision only after the cave collider is ready. Unloading restores the surface cap first, and the occupied underground region remains pinned. Existing buildings reserve regions during save migration. Both terrain generators are supported without changing their height functions or resource identities.

Entrance geometry is clipped triangle-by-triangle against the actual surface height, including shared cut vertices, so sparse SDF bounds cannot produce black walls above ground. The same clipped mesh feeds Rapier. Exposed entrance rubble uses daylight lighting separately from underground rock. Reload existing worlds to regenerate these transient meshes; no save reset or terrain-generator migration is needed. Regression coverage includes the reported `dupa2` world, above-ground raycasts and cave entrance/exit traversal; **254 tests and production build pass**.

Visual LOD skirts now also have local openings where loaded cave networks cross chunk boundaries. These skirts mask surface LOD cracks and never had physics; previously they could appear as black curtains inside traversable tunnels. Surface/collision indices remain unchanged, and skirts restore when caves unload. **259 tests and production build pass**; see [cave curtain fix](docs/cave-curtain-fix.md).

Limestone, frozen and deep mineral environments depend on climate, depth and geology. Caves contain instanced formations, shallow level pools, glowing crystals/mushrooms and abandoned mines with timber supports, tracks, lanterns and persistent storage crates. Mining reuses normal targeting, tool wear, inventory rewards and resource mutations. Copper/tin require a stone pickaxe; iron/crystal require a reinforced pickaxe. Cave shelter suppresses surface weather and wind exposure, applies underground temperature and retains campfire warming. Animals avoid entrances.

Craft **Torch: 3 Wood + 2 Fiber** in 2 seconds. Equip it through slots **1–6** for handheld light; press **B**, then **LMB** to place it on a floor or deck. **E** opens mine crates through the existing storage UI. Craft **Reinforced Pickaxe: 8 Wood + 16 Stone + 3 Fiber Rope** in 6 seconds. Torches currently have unlimited fuel. **Settings → Underground lighting** controls the 1–8 nearby-light limit (default 6) and dust/drips/ambience. Cave materials exclude sunlight and use a fixed local-light pool, with daylight fading near entrances. Audio uses the existing gesture-unlocked context and volume controls.

Development builds expose **Settings → Underground workshop**: grant an exploration kit, teleport to the nearest entrance or a chamber, visualize graph/region boundaries/entrances/ores/biomes, show wireframe or physics, toggle geometry, retry the worker and inspect active regions, queue, generation time and buffer estimates. Start a fresh seed such as `/?seed=stage11-validated` for exploration without old-base reservations. Teleports still wait for physical ground before **Enter world** becomes available. Debug visualizations are off by default and the workshop is omitted from production.

**Validation:** all **202 tests pass**, including 40 new cave tests. `npm run build` passes TypeScript checks and the production build. Coverage includes real Rapier entrance/exit traversal and eight tunnel round trips, mesh validity, worker cancellation/unloading, terrain v1/v2 compatibility, preserved buildings, ore targeting/yields/tool wear, torches, crate loot, save/reload below sea level, temperature/shelter/campfire integration and cleanup. The WebGPU browser preview showed underground lighting, mine geometry, weather exclusion and restored cave position without console errors. This is not a sustained movement benchmark or a WebGL 2 device certification. Vite still reports large Three.js/Rapier bundles.

**Current limits:** networks in different macroregions do not connect. Extraction uses a stylized 2 m lattice and the same visual/collision mesh, without independent cave LOD. Entrances are graded, grid-aligned real openings with rocky lips rather than fully sculpted arches. Water is confined to static shallow terminal basins; flowing streams, swimming and complex flooding are absent. Torches stand on floors/decks and cannot attach to walls. Mines have simple track sections, with no moving minecarts or NPCs. Uploading meshes and creating colliders still require bounded main-thread work; no hardware-independent FPS guarantee is claimed.

See **[Stage 11 architecture, changed files, configuration and validation](docs/stage-11.md)**.

![Stage 11 underground mine with handheld torch and cave shelter HUD](docs/stage-11-cave.jpg)

### Terrain-aware cave entrances

Wejścia nie wycinają już prostokątnej rampy. Generator 2 wybiera stok i orientuje wylot w dół zbocza, a na płaskim terenie tworzy niewielki, nieregularny pagórek skalny. Otwór wynika ze wspólnego pola tunelu: lokalnie przycięte trójkąty terenu i Rapier używają tej samej geometrii. Profile zachowują istniejące komory, kopalnie oraz identyfikatory rud i łupów. Regiony starych baz zachowują wcześniejsze wejścia, żeby nie zmieniać gruntu pod budowlami.

Konfiguracja: `caveEntranceSettings.caveEntranceType` (`auto`, `hillside`, `rocky_mound`), `terrainBlendRadius` (16–30 m), `entranceIrregularity` (0–1). Podgląd: Settings → Underground workshop → Go to nearest entrance. Wystarczy odświeżyć grę; reset świata nie jest potrzebny. Szczegóły architektury, ograniczenia i walidacja: [terrain-aware-entrances.md](docs/terrain-aware-entrances.md). 270 testów, TypeScript i produkcyjny build przechodzą.

Wejścia skalne mają teraz łamane ściany i boczne głazy, trawiaste półki oraz roślinność zgodną z biomem. Wykluczenie trawy obejmuje otwór i strome skały zamiast całego prostokąta wokół wejścia; kandydaci roślinności są przywracani po wyładowaniu jaskini. Aktualna walidacja: 272 testy, TypeScript i build produkcyjny przechodzą.

## Stage 13: workshops, smelting and equipment progression

Craft and place **Workbench, Furnace, Forge, Charcoal Kiln and Repair Station** through the existing inventory/building systems. **TAB** crafts the station item, **B → LMB** places it, **R** rotates, **E** opens it within 3 m, **ESC/TAB** closes the shared station/container dialog. Stations need level supported ground; use a foundation on uneven terrain. Movement and attacks are suspended while the dialog is open.

The panel separates inputs, fuel and output, and provides ingredient loading, quantity selection, eight-job queues, progress, fuel/temperature, technology requirements, station upgrades, and equipment Upgrade/Repair tabs. Drag/drop, splitting and Shift-click use existing atomic inventory transfers. Full output capacity rejects a new job before spending anything. A quantity selection is one batch, delivered atomically at completion.

Progression: place a Workbench → Workshop → smelt copper/tin → Bronze Age → forge **2 Copper + 1 Tin → 3 Bronze** → upgrade Forge to level 2 → Iron Age. The Kiln turns input wood into charcoal while burning additional fuel wood. The Furnace burns charcoal to process copper, tin and iron ores. New bronze/iron tools, sword/spear and armor integrate with existing harvesting/combat/equipment. Gear levels 1–4 improve configurable statistics, preserve UID/metadata and durability ratio; repairs consume proportional material costs atomically. Production uses the saved simulation clock at 4 Hz, survives streaming/reload and pauses while the game is closed.

The existing mod API adds validated `stations`, `fuels`, `technologies`, `upgrades` and `repairs` registries alongside `recipes`. A complete disabled example is [workshop-example/mod.json](public/mods/workshop-example/mod.json). Save schema 11 preserves older worlds and item identities. Missing mod profiles retain the existing safe refusal-to-load behavior rather than replacing saved content.

Important files: `src/crafting/StationRegistry.ts`, `StationService.ts`, `EquipmentStats.ts`, `StationGeometry.ts`, `StationEffects.ts`; `src/ui/StationPanel.ts` and `ContainerUI.ts`; building/combat/equipment integration; `src/persistence/WorldMutationStore.ts`; `src/mods/ModCatalog.ts`, `ModLoader.ts`, `ModTypes.ts` and `api.ts`; `tests/stations.test.ts`. DevTools exposes `stations.*` counters. Development-only **Settings → Crafting workshop → Grant station supplies** provides a kit for inspection on a test seed.

See [Stage 13 controls, recipes, architecture, mod API, validation and limits](docs/stage-13-crafting.md). The production build includes strict TypeScript checking. Existing large Three.js/Rapier bundle warnings remain; no sustained FPS guarantee is inferred from automated tests.
`npm test`: **298 tests pass** (including 26 new station tests). `npm run build`: TypeScript and production build pass.

### Cold exposure balance and feedback

Cold adaptation now uses `survivalConfig.coolingResponse = 0.0025` (previously 0.025), giving time to react over minutes. Warming retains `temperatureResponse = 0.025`. Freezing below 35 °C causes **0.12 HP per active real second / 7.2 HP per minute**, down from 1.2 HP/s. Shelter, wetness, wind and campfire heat still use the existing environment model; no save reset or schema migration is needed.

An amber warning starts below 36 °C before cold damage. During damage, a persistent notice immediately below HEALTH states the condition, combined HP loss per minute, body temperature/35 °C threshold and a campfire/shelter hint. The same notice appears inline in inventory, station/storage and campfire dialogs because simulation continues there. Multiple damage sources are listed together; paused needs and death suppress the warning. Body and air temperature labels are distinct. No flashing effect or per-frame DOM rebuild is added.

Changed: `src/survival/SurvivalService.ts`, `StatusEffects.ts`, `SurvivalWarnings.ts`, `SurvivalUI.ts`, `src/style.css`, `tests/survival-temperature.test.ts`, and the blizzard-duration regression in `tests/weather.test.ts`. Validation: **303 tests pass**; strict TypeScript and production build pass. WebGPU browser inspection on the isolated seed `temperature-warning-check` verified the HUD notice and its visibility in inventory, without console errors.

![Persistent cold damage warning below the health bar](docs/temperature-warning.png)

## Stage 21: networking and diagnostics

Multiplayer now uses a server spatial grid (160 m enter / 192 m leave), revisioned region snapshots/deltas, shared public Colyseus views, private container/inventory updates and durable command receipts. Prediction and server-tick interpolation reuse the existing Rapier controller; transport reconnect rebuilds nearby state and safely retries pending operations. Protocol 2 needs matching frontend/server images and preserves existing PostgreSQL worlds and single-player saves.

Open **Network** or press **F8** for measured bandwidth, patch sizes/rate, AOI, prediction/interpolation and server timings. Vite-only controls simulate delay/jitter/input omission and reconnect. Run `npm run test:network` for isolated PostgreSQL integration checks, and `npm run load:network:postgres -- --counts=2,4,8 --seconds=20` for synthetic load scenarios. Neither command uses the existing game database volume. Architecture, config, audit gaps and limitations: [Stage 21](docs/stage-21-networking.md); results: [network measurements](docs/stage21-network-measurements.md).

## Stage 20: dedicated multiplayer

Single-player and its IndexedDB saves remain separate. Multiplayer uses a headless Colyseus/Rapier server, PostgreSQL, server-issued guest characters and the existing gameplay services. The server owns movement, harvesting, inventory, crafting/stations, structures, PvE, wildlife, survival, time/weather and fishing rewards. Clients render and predict/reconcile movement.

With Docker Desktop running:

```sh
npm run multiplayer:up
```

Open **http://localhost:8088/?multiplayer=1**, connect to **http://localhost:2572**, then select **Enter shared world**. The helper preserves secret files, configuration and the database volume. Settings: ignored `.docker-local/stage20.env`; logs: `npm run multiplayer:logs`; stop without deleting saves: `npm run multiplayer:down`. For two guests in the same browser, use **Character profile → New profile** and choose a different profile in each tab. **Display name** only renames a character. The **original character** profile retains existing progress; guest credentials remain in browser storage. After a lost connection the same character may be reserved for reconnection for up to 20 seconds.

Controls: WASD/mouse, Shift sprint, C crouch/dive, Space jump/ascend, 1–6 hotbar, TAB inventory/crafting, B/R build/rotate, F interact by default (saved F/G/Q preference applies), LMB harvest/PvE/fishing. Network shows RTT, jitter, bandwidth and reconciliation. Inventory does not pause the shared world.

Production preparation extends the existing self-hosted GitHub Actions deployment with frontend/server GHCR digests, a private PostgreSQL volume and an opt-in multiplayer Compose profile. Configure the API Cloudflare Tunnel hostname `api.game.maciejostrowski.dev`, allowed origins and secret files on the VM before deployment. Existing frontend-only deployment remains supported.

Current multiplayer is a surface cooperative world: cave/dungeon/POI authority, server mod loading, sleeping-bag binding and the full advanced single-player combat controls remain outside this first implementation. Public WSS and sustained eight-player performance need verification on the target host. Automated tests were not rerun after the request to skip them.

See [server setup, architecture, configuration, controls, deployment and limitations](docs/stage-20-multiplayer.md).

### Mobile and tablet UI

Touch devices automatically get an analog joystick, drag-to-look, action buttons and the existing six-slot hotbar. The entry/pause screen also has a manual input-mode selector for hybrid devices. Phones use inventory/equipment/crafting tabs and item details sheets; tablets use split workspaces. Touch settings are behind the gear button. See [mobile controls and validation](docs/mobile-controls.md) for gestures, transfers and known device-testing limitations.

### Independent landscape rendering

The horizon is now a separate worker-generated heightfield, without distant gameplay objects or physics. Settings → Rendering separates landscape distance (up to 64 base chunks), detailed terrain, simulation distance and object-detail reach. At the standard 128 m chunk size, select 16–32 for a 2–4 km landscape. Increasing this value keeps the nearby gameplay-chunk footprint bounded. See [architecture, settings, measurements and limits](docs/distant-terrain.md).

Distant forests now reuse the same horizon worker and biome/habitat rules. Static instanced stands provide middle-distance trees and far silhouettes out to 4 km, with fog, continuous LOD morphing and adaptive density/range. Settings exposes **Distant forests** and **Adaptive forest quality** without changing near trees or server simulation. See [implementation, controls, benchmark and compromises](docs/distant-vegetation.md).

Vegetation streaming now uses bounded mesh/buffer pools, reuses prepared render state, and merges compatible trunk/crown batches without changing models, density, resource IDs or world distance. See [pooling architecture, validation and before/after measurements](docs/vegetation-pooling.md).

The shared renderer uses logarithmic depth to stabilize distant ocean/beach intersections with the first-person 6 cm–24 km camera range. See [ocean depth precision and measured cost](docs/ocean-depth-stability.md); no render-distance or geometry reduction is involved.

Water surfaces also use a small shared mip-filtered normal map and angle-dependent sky color for moving ripples and highlights, without reflection passes or geometric waves. See [water surface detail and measurements](docs/water-surface-detail.md).

World-anchored chunk transforms now update once, and short resource-targeting rays use a conservative instance grid before exact triangle tests. Distances, content and server authority are unchanged. See [CPU optimization measurements and tradeoffs](docs/world-cpu-optimization.md).

Compatible near vegetation now batches across 2×2 chunks while retaining original interaction IDs. Chunk details and refreshes are processed incrementally under a soft CPU budget, with collision ground prioritized. See [regional batching, streaming budget and measurements](docs/regional-batching.md).

Client terrain collision now streams under a separate soft 1 ms budget. Large surface meshes use exact triangle partitions; the player waits safely until ground and resource collision are complete. Authoritative server loading remains synchronous. See [collider streaming measurements and limits](docs/collider-streaming.md).

Object-independent LOD, forest and water-sky uniforms now share buffers per render call. Detailed diagnostics separate uniform uploads from geometry uploads. See [render submission measurements and pixel-parity validation](docs/render-submit-uniforms.md).

Distant terrain patches now batch into static 2×2 sectors while preserving worker generation, near-terrain masks and landscape detail. See [sector batching measurements, memory and culling tradeoffs](docs/horizon-sector-batching.md).

The WebGPU renderer also defers draws that reference an unfinished asynchronous pipeline, preventing invalid GPU submissions during streamed material preparation and queue resets. The same report includes the native before/after regression check.

Live terrain now joins LOD boundaries with one batched transition-strip mesh instead of downward walls. Detailed terrain and collision data stay intact, and render distance is unchanged. See [terrain seam architecture, measurements and validation](docs/terrain-seams.md).

Terrain transitions now cache local surface plans and reuse vertex ranges. Client collider/chunk/horizon/material streaming shares a soft CPU budget, and unchanged seam buffers no longer upload every frame. See [client streaming changes, controlled renderer comparison and remaining limits](docs/client-streaming-optimization.md).

New worlds begin with three simulated minutes of dry, mild weather, then blend into normal seeded regional weather over five minutes. This introduction is saved with the weather clock and does not restart on reload. Existing worlds retain their saved weather.
