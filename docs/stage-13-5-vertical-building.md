# Stage 13.5 — vertical access

## Controls and construction

Use the existing **B** building menu, **R** to cycle valid authored orientations, **LMB** to place, and **ESC/B** to cancel. Categories now include **Floors**, **Vertical Access**, **Doors & Hatches**, **Structures**, and **All**. Costs are deducted only after support, placement and collision validation succeed.

| Piece               | Cost    | Attachment / function                                                   |
| ------------------- | ------- | ----------------------------------------------------------------------- |
| Floor Hatch Frame   | 20 Wood | Standard 3 × 3 m floor anchors; 1.4 × 1.6 m physical opening            |
| Hatch Door          | 10 Wood | Only a compatible hatch opening; E opens/closes                         |
| Wooden Ladder       | 12 Wood | Either face of a wall/doorway, or the ladder socket of a hatch frame    |
| Stair Opening Floor | 20 Wood | Standard floor anchors; 1.8 m wide opening reaching the upper exit edge |

To build a ladder passage: place a foundation and supported walls/pillars, snap a **Floor Hatch Frame** into an upper floor position, then aim at its centre to attach **Hatch Door** and **Ladder**. The ladder extends 3 m below the frame. **E** attaches from the front of the ladder, **W** climbs up, **S** climbs down, and **Space** releases with an optional small jump away. Mouse look remains free. The HUD reports climbing and explains a blocked hatch or unavailable landing. Opening a pack/station interface holds the player on the ladder; attacks/building are disabled while climbing.

A hatch must be open before the player can pass it. You can look at it and use **E** while on the ladder. Its upper exit is the solid ledge behind the ladder, opposite the hinge; keep that landing clear. Closed hatches stop the same player capsule used everywhere else. The complete swing is checked before toggling, and a moving hatch pauses if a player or solid obstruction enters its path after activation.

For stairs, place a **Stair Opening Floor**, then aim at its centre to snap the existing **Wooden stairs** into the `stair-run` socket. Add a normal supported floor beyond the stairwell's upper exit edge. Existing stairs rise 3 m over a 3 m run, so this floor has an opening reaching that edge instead of a rear crossbeam blocking headroom. Support the stairwell from a **side wall or pillar**, leaving the actual route clear. Place another lower deck beyond the bottom end if needed. Old stair/floor anchors and old bases retain their original layout.

## Implementation

All four pieces use `BuildingRegistry`, authored sockets/connectors, transactional `BuildingService` placement and the existing support graph. Removing a frame/support removes its dependent hatch/ladder according to ordinary collapse rules. Open floors consist of separate ring/side strips in both the merged model and Rapier cuboids; no full-floor collider spans an opening. Models include planks, beams, hinge hardware, a hatch handle, ladder rails and rungs, and share existing wood/weather materials and instancing.

`LadderClimbing` extends `PlayerController` with an explicit climbing state. It uses `computeColliderMovement` and `setNextKinematicTranslation` with the real player capsule for alignment, vertical motion and landing transfers. There are no per-frame player teleports. Gravity is suspended while attached, autostep/snap-to-ground are restored on exit, and the controller checks clear capsule space plus five short support rays before leaving onto a landing. Missing support holds the player at the endpoint, with reverse/Space available. Floors, ceilings and closed hatches still block movement. Stamina uses `PlayerStats.spend`; default speed is **5 m/s**, default movement drain **5 stamina/s**. Distant ladders perform no player queries.

Generic hinge metadata drives the same existing door animation, instanced mesh transforms, swept validation and collider poses. The normal `doorOpen` flag stores the hatch's open/closed state. The existing saved `type`, `position`, `yaw`, `supportIds` and `snap` fields already represent frames, ladder mounts and stairwell orientation. **Save schema stays 11**; no mesh buffers, animation angles or climbing state are serialized. Existing saves do not require reset or a terrain migration. Reloading while midway on a ladder restores ordinary player physics, just like reloading during a jump; attach again with E.

Floor openings and open hatches are excluded from weather-cover tests; frame strips and closed hatches can provide actual local cover. This uses the existing weather and shelter caches. The roof wetness/snow texture remains a coarse approximation, while point cover tests use the opening dimensions.

## Configuration and mods

The existing **API 1** adds a `buildings` registry. JSON uses `content.buildings.add` / `.patch`; TypeScript plugins use `api.buildings.register()` / `.patch()`. New IDs must belong to the mod namespace. Definitions are validated and committed with the rest of the catalog before engine startup. Generated station definitions remain separate and are rebuilt after the building catalog is committed. Existing world mod-profile protections still apply.

New optional `BuildingDefinition` fields:

- `model`: a supported procedural template (`floor`, `wall`, `doorway`, `door`, `roof`, `stairs`, `pillar`, `hatch-frame`, `hatch`, `ladder`, `stair-opening`). Required for new namespaced definitions.
- `category`: one of the menu category names above, excluding All.
- `opening: {width, depth, center:[x,z]}`: rectangular hole inside the 3 m module. Registration derives matching floor-strip colliders.
- `hinge: {pivot:[x,y,z], axis:'x'|'y', angle}`: radians; shared animated collision/interaction state.
- `climb: {height,width,offset:[x,y,z],speed,stamina,reach,topExit:[x,y,z],bottomExit:[x,y,z]}`: local-space climb route and safe landing targets. Registration derives rails/back collision; geometry follows height/width/offset.

Use the usual `sockets` / `connectors` with `hatch-opening`, `ladder-mount`, `ladder-top`, or `stairs-opening` to define compatibility. The entry point `src/mods/api.ts` exports all new types. Definitions still include the normal costs/refunds, footprint, health and collision data. A complete disabled example is [vertical-example/mod.json](../public/mods/vertical-example/mod.json). Enable examples on a dedicated modded seed, following [modding.md](modding.md).

These are authored climb routes and reusable model templates, not an arbitrary mesh importer or free-climbing system. Configure landing vectors onto actual supported surfaces. No valid landing means the controller holds position rather than ejecting a player into empty space.

## Debug and performance

Development **Settings → Building workshop** provides **Show snap points**, **Inspect nearest ladder/hatch** and **Build vertical access demo**. Give yourself wood with the existing **Grant building supplies** first. The demo searches for a supported building site, spends normal wood costs and uses normal placement checks; if a site is unsuitable it reports the placement failure. It creates a foundation, wall, hatch frame, open hatch and ladder, then positions the view for E interaction. Debug controls are absent from production.

Snap markers share one instanced batch capped at 256. Geometry/material caches and existing nearby building/collider streaming are reused. Only moving hinges upload matrices; dirty batch tracking is reused rather than allocated each frame. Structural recalculation remains change-driven. DevTools counters:

- `buildings.activeLadders`
- `buildings.hatchColliders`
- `buildings.climbingMs`
- `buildings.integrityMs` (most recent structural graph recalculation)

## Validation

**325 tests pass**, including 20 new vertical-building tests. `npm run build` passes strict TypeScript and the production build. New tests use real Rapier character movement for climbing up/down, all quarter-turn orientations, upper/lower landings, jump dismount, stamina, solid-floor/closed-hatch blocking, opening/closing and mid-animation obstruction, stair ascent/descent, support removal, exact costs, rejected orientations, reload/streaming, weather cover and modded definitions. Existing generation, inventory, combat, station and mod tests remain green.

Browser verification at 1280 × 720 with WebGPU on an isolated seed confirmed the normal-cost five-piece demo, persistent structures after reload, E attachment, W ascent, S descent, stamina usage and automatic exit onto the upper frame (HUD changed from CLIMBING to STANDING, camera height 129 → 132). Automated tests are not a sustained device-performance benchmark. Vite's existing large Three.js/Rapier bundle warnings remain.

Important files: `src/building/BuildingRegistry.ts`, `BuildingGeometry.ts`, `BuildingPhysics.ts`, `BuildingRenderer.ts`, `BuildingController.ts`, `BuildingHUD.ts`, `BuildingWorld.ts`, `BuildingCover.ts`; `src/player/LadderClimbing.ts`, `PlayerController.ts`; `src/core/Engine.ts`, `src/debug/SurvivalHUD.ts`; existing mod/catalog and environment/weather adapters; `tests/vertical-building.test.ts`.
