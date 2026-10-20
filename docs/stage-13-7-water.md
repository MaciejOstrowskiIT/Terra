# Stage 13.7 — rivers, swimming and fishing

## Compatibility and generation

Save schema **12** reads versions 1–11 and protects new hydrology worlds from older builds that would otherwise ignore river metadata. Existing terrain generators **v1 and v2 remain available**. New worlds record `generation.waterVersion: 5` and a snapshot of river parameters. Worlds lacking that metadata load hydrology **v2**; explicit **v3/v4** saves also retain their terrain. Existing structures and mutation IDs are untouched. Use a previously unused seed to opt into v5's varied depths. Tributary containment and water-mesh clipping fixes also apply to existing v4 worlds after reload. Unsupported legacy v2/v3 reaches may remain dry; swimming/fishing queries agree with the renderer.

`RiverHydrology` extends the existing bounded regional D8 graph. Stable node coordinates and world seed determine drainage, connected downhill segments and terminal lakes. Curved centerlines share node-derived elevations and widths; interior variation vanishes at joins. Width uses drainage contribution, slope and seeded node variation. A smooth cross section supplies the heightmap bed, bank transition, depth and flow. `RiverSurface` clips water against the same triangulated height grid used for terrain colliders. Near water the grid is consistently 2 m at all LODs, bounded to 32–128 segments per configured chunk size. Geometry generation stays in the terrain worker; typed water attributes transfer with positions.

V4 profiles expose stable ID, center, surface elevation, width, depth, direction and speed. Drainage nodes use a conservative lower envelope of the original terrain on a 48 m lattice, with shared cached 24 m samples covering the entire intervening reach. This catches depressions missed by the legacy 192 m endpoint graph. Channels only lower terrain, and downstream paths continue to a lake or the sea even when older tributaries leave the bounded flow window. Lakes are bounded to the local drainage cell. V3 terrain shaping is frozen for existing saves. Climate-dependent bank coloring, reeds, rocks and vegetation exclusion sample the resulting terrain. Water heights and currents remain logically stable while shader ripples animate. See [regression details](river-containment-fix.md).

V5 adds node-matched depth endpoints, seeded pool/riffle sequences, slope/discharge-dependent bed depths and asymmetric bend cross sections. Nominal profile depths range from 0.35–7 m at default `depthScale`; lateral bend/gravel variation further shapes the bed. The same generated heights reach the visible terrain, Rapier, water volume and material-depth attributes. Default channels keep enough width for the 2 m terrain grid. Settings are snapshotted per world; reach shape data is cached weakly instead of repeatedly hashing node parameters. See [continuity and depth details](river-continuity-depth.md).

`WaterVolumeSystem.query(x,y,z)` is shared by player movement, survival head/wetness checks, fishing, spawn recovery and underwater presentation. It provides surface/bottom/depth, flow, type, stable ID and containment. Cave pools reuse the underground query adapter. Wildlife/building/cave placement retain the same generator's water-level checks, so they use the same hydrology without a second network.

## Controls and survival

| Action           | Control                                                              |
| ---------------- | -------------------------------------------------------------------- |
| Enter deep water | Automatic swimming; shallow water remains walking/wading             |
| Move             | WASD; mouse look remains free                                        |
| Rise             | Hold Space                                                           |
| Dive             | Hold **C** or Left Ctrl; C avoids browser Ctrl+W close-tab shortcuts |
| Faster swim      | Hold Shift; consumes stamina                                         |
| Ladder           | Existing E / W / S / Space controls take precedence                  |

`Swimming` is a mode of `PlayerController`, using its existing capsule and Rapier KCC. Currents accelerate smoothly and remain bounded. Buoyancy brings an idle swimmer's head above the surface. Physical banks/walls/buildings still collide; missing collision chunks hold movement. Entry/exit thresholds have hysteresis. Overlays hold a swimmer in place. Oxygen continues to follow survival time while inventory is open, so open it in a safe breathing position.

Oxygen starts at **100**, drains **6/s** while the actual camera/head is submerged and regenerates **22/s** in air. At zero, drowning deals **5 HP/s** and labels the cause of death. Oxygen persists in the existing survival state; older saves default to full oxygen. Swimming positions use the usual saved position field and capsule/streaming checks on restore. Immersion increases wetness and cold response through the existing survival/environment system.

Underwater fog reduces visibility, a subtle surface-crossing overlay marks entry/exit, and one smooth master audio low-pass filter muffles existing game sounds. The normal weather particles are suppressed underwater.

Underwater transitions now reuse `SceneFog`: surface weather, caves, diving and disabled atmospheric fog change the parameters of one persistent Three.js fog object. This preserves the renderer's fog-node cache key instead of rebuilding scene shader variants on the first dive. A translucent overlay replaces the full-canvas CSS filter and animated inset shadow; crossings no longer read `offsetWidth` or force synchronous layout. Camera submersion uses a small hysteresis band to avoid repeated flashes near the surface. `water.presentation` is included in detailed profiler zones.

The transition regression tests exercise the installed Three.js node cache and repeated surface oscillations without layout reads. The focused rendering/water/cave suite passes **67 tests**, and strict TypeScript/production build pass. A short WebGPU browser check of diving and surfacing showed rolling maximum frame intervals around **17–21 ms** with no renderer console errors; this does not rule out unrelated streaming/driver stalls.

![Diving after the transition performance fix](underwater-transition-performance.png)

## Fishing loop

Craft **Fishing Line** (3 Fiber), **Fishing Bobber** (1 Wood), **Fishing Bait** (1 Edible Greens), then **Fishing Rod** (8 Wood, 2 Fiber Rope, 1 Bobber). The rod includes a reusable bobber. Equip it in the hotbar.

1. Hold LMB to charge; release to cast within a maximum 24 m.
2. A bounded trajectory checks physical obstacles and an actual water volume. Dry/blocked casts do not consume supplies.
3. A successful cast consumes **one line and one bait**, and wears the rod by one durability, atomically.
4. Watch the visible bobber and ripple. When **BITE** appears, hold LMB within two seconds to hook.
5. Hold LMB to reel, release to ease tension. Continuous high tension breaks the line; prolonged slack loses the fish.
6. A successful catch enters the normal inventory once. If full, clear space and press LMB to collect. Switching equipment, entering a menu or moving over 4 m cancels an active cast.

Freshwater species are **Trout, Carp and Perch**; saltwater species are **Cod and Mackerel**. Species weights use water type, depth, climate temperature, dawn/dusk, rain and bait preferences. Bite choice/timing uses world seed plus a persistent cast sequence, and simulation runs at the fixed physics step. No render-FPS-dependent random checks.

Raw fish and species items use existing consumables (raw fish can cause poisoning). All can cook into **Cooked Fish** at a fueled campfire: +38 hunger, +3 thirst, +2 health. No separate inventory, crafting or cooking implementation. Equipment durability, fish items, catch count and cast sequence are saved; waves, bobber positions and in-progress minigames are transient.

## Rendering, configuration and mod API

The installed Three.js `WaterMesh` was inspected: it is a flat reflective water helper with a reflector pass. This stage instead uses shared **MeshStandardNodeMaterial/TSL** with vertex flow/depth attributes, directional ripples, depth colors, subtle shore foam and transparency. This supports WebGPURenderer and its WebGL 2 backend without per-river reflection passes or WebGL-only ShaderMaterial. Surface waves do not displace the logical collision/waterline.

`swimmingConfig` controls wading/swimming thresholds, hysteresis, speeds, current response and stamina drain. Default river settings are in `WaterDefinitions`: width 3–30 m, depth scale 1, bank blend 12 m, meander 1 and flow scale 1. The default `terra:water` preset controls shallow/deep/foam colors, opacity and roughness; `terra:river/lake/ocean/cave` definitions configure water temperature/clarity.

API 1 adds `fish`, `rods`, `baits`, `rivers`, `waterBiomes` and `waterMaterials` registries using the existing `content.<registry>.add/patch` and typed `api.<registry>.register/patch`. New IDs must be namespaced. Fish items/effects/recipes are registered through existing registries; fish/rod/bait definitions validate their item references together. Patch `terra:rivers` before creating a new world: its values are snapshotted into generation metadata and sent to workers. Changes do not silently reshape old worlds. For additional water profiles, the last registered river/material profile wins in mod load order; the last biome profile of a given water type wins. Existing mod fingerprint checks still protect saves. Example: `public/mods/fishing-example/mod.json` (disabled).

## Diagnostics

Development Settings → **Water & fishing workshop** exposes centerlines, flow vectors, width/depth profiles, water volumes, player submersion and fishing range overlays. They reuse one bounded line buffer and update at 2 Hz only when enabled. **Grant fishing supplies** fills a free hotbar slot and gives line/bait; **Inspect nearest water** finds a loaded deep sample and uses ordinary safe spawning on a nearby bank. Saved hydrology version is visible read-only in Generation. All workshop controls are excluded from production.

Profiler counters include `water.generationMs` (worker water geometry), `water.streamingMs` (main-thread water buffer installation), `water.meshes`, `water.triangles`, `water.drawCalls` (estimated submitted water meshes, not occlusion results), `water.queries`, `water.swimmingMs`, `water.fishingActive`, `water.visibleFish` (0). Existing chunk/worker timings cover streaming and total generation. Water uses the main render pass, so isolated water GPU time is explicitly **N/A**, rather than inferred from the whole frame.

## Validation and limitations

The complete suite passes **384 tests across 23 files**, including river continuity/depth regressions and existing gameplay checks. `npm run typecheck` and `npm run build` pass. Vite retains the existing large Three.js/Rapier bundle warning. Tests cover determinism, finite shore clipping, continuity, widths, varied bed depths, physical containment, monotone profiles, banks/outlets, height buffers, water queries, real Rapier swimming/collisions/physical bank exit, upstream effort, fixed-step consistency, oxygen, casts/bites/tension/rewards/full packs, actual campfire cooking and consumption, mod validation and legacy saves.

Browser verification confirmed WebGPU entry from a bank, SWIMMING → DIVING → SWIMMING, oxygen decreasing to 83% and recovering to 100%, drifting with the current, fishing casts, bobber/line/ripples, a bite prompt and line break on excessive tension. A separate WebGL 2 world loaded v3 and completed a cast into sloping water with the visible bobber. Final clean starts had no renderer/shader console errors. These are functional checks, not a sustained performance benchmark; streaming/first-use work can still cause frame spikes.

![Fishing in WebGPU](stage-13-7-fishing.png)
![Diving and oxygen](stage-13-7-diving.png)
![WebGL 2 fallback](stage-13-7-webgl.png)

The regional drainage graph has a bounded five-edge catchment horizon and terminal lakes; it is not a global watershed or fluid simulation. Width and direction transitions are procedural, and water meshes follow a 2 m triangulated grid rather than a sub-meter shoreline. There are no dynamic flooding volumes, caustics, underwater terrain destruction or full rope physics. Independent visible fish schooling is optional and not implemented. A pending catch/minigame is discarded on reload; collected inventory rewards and progression persist. Full long-duration GPU/device stress benchmarking is still required; this stage does not claim to fix every pre-existing renderer stall.

Important files: `src/world/RiverHydrology.ts`, `RiverSurface.ts`, `ContinentalGenerator.ts`, `GenerationMetadata.ts`, `SurfaceMaterials.ts`; `src/water/*`; `src/player/Swimming.ts`, `PlayerController.ts`, `PlayerSpawnManager.ts`; `src/fishing/*`; existing Engine, persistence, survival, inventory/cooking, held items, audio and mod adapters; `tests/water-fishing.test.ts`.
