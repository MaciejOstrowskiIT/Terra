# Stage 13 — crafting stations and progression

## Playing

Craft station items in the ordinary inventory (**TAB**), then **B** → choose the station → **LMB** on a level supported surface. **R** rotates it. Aim at the placed station and press **E** within its configured range (3 m by default). The shared container dialog releases pointer lock and suspends movement/attacks; **ESC/TAB** closes it without opening the pause menu.

Stations have **8 input slots, 1 fuel slot and 8 output slots**. Use normal drag/drop, RMB splitting and Shift-click transfer. The station panel also offers **Load ingredients from pack** and **Add one fuel from pack**. Output slots reject manual insertion. Reserved inputs/output capacity cannot be moved or swapped while a craft is queued. Cancel a job to release its reservations; ingredients remain in the input inventory.

Select a recipe, quantity 1–10, load its ingredients and choose **Queue craft**. Each station accepts up to eight jobs. Each selected quantity is one batch: its whole output is delivered atomically at the end, not one item at a time. Capacity is reserved before accepting a job; a full output inventory rejects enqueue without spending ingredients or fuel. Collect existing output or cancel a reservation to make room.

| Station        | Placement item recipe                                             | Purpose                                                                                      |
| -------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Workbench      | 20 Wood + 5 Fiber, by hand                                        | Advanced wooden equipment; stone/leather upgrades and repairs; Forge/Repair Station crafting |
| Furnace        | 30 Stone + 15 Wood, by hand                                       | Copper, tin and iron ore processing; charcoal fuel                                           |
| Charcoal Kiln  | 15 Stone + 20 Wood, by hand                                       | Wood → charcoal; separate wood input and wood fuel                                           |
| Forge          | 6 Copper Ingots + 2 Tin Ingots + 20 Stone + 15 Wood, at Workbench | Bronze alloy, metal tools/weapons/armor, metal upgrades and repairs                          |
| Repair Station | 15 Wood + 10 Stone + 2 Fiber Rope, at Workbench                   | Stone, leather, bronze and iron equipment repairs                                            |

Progression is world-specific and follows actual discoveries and placed stations:

1. **Primitive** is available initially. Build a Workbench to unlock **Workshop**.
2. Mine copper/tin using a stone pickaxe. Process them at a Furnace: copper takes 12 s, tin 10 s. Seeing both ingots in a player or station inventory unlocks **Bronze Age**.
3. Craft and place a Forge. **2 Copper + 1 Tin → 3 Bronze Ingots** takes 8 s. Bronze tools, sword and chestplate require Forge tier 2.
4. Discover bronze and upgrade a Forge to level 2 to unlock **Iron Age**. The first Forge upgrade costs 6 Bronze Ingots + 10 Stone. The tier 3 Forge can craft iron equipment. Iron ore requires the existing reinforced pickaxe, which is now crafted at the Workbench. Iron smelting takes 18 s.

Unlocked technologies remain unlocked if a station is later removed, but station-bound recipes still require the correct station. Recipe discovery records ingredients seen and technology availability. Configured recipe prerequisites refer to these discoveries. Legacy item IDs, terrain versions and placed buildings retain their identities; already queued legacy hand crafts can still finish.

## Fuel, upgrades and repairs

The Kiln converts one input Wood into one Charcoal in 8 s. It burns additional Wood from the fuel slot. One fuel Wood supplies 30 s at base rate. One Charcoal supplies 60 s to a base Furnace. Stored energy, burn rate and remaining energy persist. Empty fuel pauses work; adding accepted fuel resumes it. Idle stations retain unused fuel energy. The Forge, Workbench and Repair Station do not require consumable fuel in the default balance.

Station levels range from 1 to 4. Each level adds one effective tier and 15% of base processing speed; upgrade material costs scale with current level. Equipment has independent levels 1–4 stored in instance metadata. Default equipment modifiers per extra level: damage +15%, harvesting +20%, maximum durability +25%, armor mitigation +12%. Upgrade costs are base cost × current level². The existing item UID, other metadata and current durability proportion are preserved. Combat, harvesting, armor and durability restoration read the same effective statistics.

Use the **Upgrade** tab for a preview and material cost, or **Repair** for proportional costs based on missing durability, rounded up. Ordinary repairs require the full quoted cost. Mod repair rules can enable partial repairs; the available fraction restores matching durability without exceeding its upgraded maximum. Costs and changes commit atomically. Items reserved by crafting cannot be upgraded or repaired.

## Architecture and persistence

`StationRegistry.ts` defines validated station/fuel/technology/upgrade/repair registries. `StationService.ts` owns authoritative progression and station state, with a runtime `CraftingService` per station. It reuses the reservation/completion engine and `InventoryService`; building containers hold the actual items. There is no second player inventory or independent recipe engine. `EquipmentStats.ts` centralizes level formulas. `StationPanel.ts` extends the existing `ContainerUI` and its shared cursor/transfer operations.

Work advances from `SurvivalService.clockMs` at a coarse 250 ms cadence, independently of render frames, mesh streaming and loaded colliders. Fuel/job boundaries are processed exactly within each update. Menus/debug flight pause world simulation; an open station inventory does not. Closing the game does not advance production. Only metadata, queues and inventories persist, never geometry/particles. Save schema **11** adds optional versioned `technology` data; schemas 1–10 migrate with empty station metadata. Both existing world keys and terrain-generator version isolation are preserved. Completion, items, next UID, fuel and progress are captured in the same IndexedDB world record. The existing repository handles atomic replacement and retry after failures.

Recognizable procedural models are merged and instanced by building type. Stations reuse building placement, collision streaming and E interactions. `StationEffects.ts` pools at most 64 smoke particles, 32 sparks and 8 animated tools, selecting at most eight active stations within 40 m at 4 Hz. Effects are warmed before play, cast no decorative shadows and share the existing audio context/settings. Station fire lights share the existing capped underground-light pool rather than adding independent shadow lights. Geometry/materials are cached and effect resources disposed.

Game DevTools counters are `stations.stations`, `stations.jobs`, `stations.cpuMs`, `stations.meshes`, `stations.colliders`, `stations.particles` and `stations.lights`. Station/job counts include authoritative placed stations; meshes, colliders, particles and lights report active presentation resources. In development, **Settings → Crafting workshop → Grant station supplies** adds station items, ores and basic materials to the current world's pack. The same folder provides **Inspect nearest …** actions for each station type. It is omitted from production.

## Modding extension points

The existing mod API version 1 is extended additively. JSON packs register data through `content.<registry>.add` and change existing definitions through `.patch`. Code mods use the equivalent `api.<registry>.register(definition)` and `.patch(id, changes)` APIs. The TypeScript interfaces are exported from `src/mods/api.ts`. Ordinary JSON packs do not execute code.

| Registry       | Key fields                                                                                                                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `stations`     | `id`, `name`, `itemId`, `tier`, `recipes` (IDs or `['*']`), `fuels` (fuel IDs), `fuelRate`, `inputSlots`, `outputSlots`, `speed`, `maxLevel`, `interactionRange`, `model`, `colliders`, `upgradeCosts` |
| `fuels`        | `id`, `itemId`, `energy`, `duration` (seconds), `stations`, optional `temperature`                                                                                                                     |
| `recipes`      | Existing recipe fields, plus `station`, optional `stationTier`, `technology`, `prerequisites`                                                                                                          |
| `technologies` | `id`, `name`, `tier`, `prerequisites` (technology IDs), `discover` (item IDs), optional `station`, `stationLevel`                                                                                      |
| `upgrades`     | `id`, `items`, `station`, `stationTier`, `maxLevel`, `costs`, per-level `damage`, `harvest`, `durability`, `armor`                                                                                     |
| `repairs`      | `id`, `items`, `stations`, `costs`, `partial`                                                                                                                                                          |

New IDs belong to the manifest's namespace, e.g. `workshop-example:compact-furnace`. A new station needs a matching item with `placeable: {kind:'station', stage:13}` and a recipe to obtain that item. Model references reuse the procedural variants `workbench`, `furnace`, `forge`, `kiln`, `repair`; custom geometry plugins are not provided. Collider entries use `{half:[x,y,z], center:[x,y,z]}`. Input + one fuel + output slots must fit within 36. A station's accepted fuel IDs and each fuel's accepted station IDs must agree. Energy burns at `(energy / duration) × station.fuelRate` per second, giving the declared duration at base rate.

See the complete, disabled-by-default [workshop example data pack](../public/mods/workshop-example/mod.json). Enable it through the existing mod list/settings on a dedicated modded world; see [the mod API guide](modding.md). Do not change a world's mod profile mid-session. Validation rejects duplicate/foreign IDs, missing dependencies/references, invalid bounds, unknown models and cyclic technology prerequisites before committing the catalog. To change an existing built-in equipment family's upgrade/repair behavior, patch its existing rule instead of adding a second competing match.

World saves retain their existing mod-profile fingerprint protection. Removing/changing a required mod produces the existing readable profile mismatch error and leaves the world record intact; reinstall the saved profile to resume. Automatic conversion of missing modded items/stations to substitutes is not implemented.

## Validation and limits

`npm test`: **298 tests pass**, including 26 new station tests. `npm run build`: strict TypeScript and production build succeed. Coverage exercises real Rapier colliders/interactions, placement/model geometry, gates/material costs, processing/alloys, fuel exhaustion/resume, full output rejection, transfer protection, queue cancellation, reload/UID isolation, simulation subdivision, old-schema migration, upgrades/durability/repairs, mod registration and pooled-resource cleanup.

Browser WebGPU verification used the isolated seed `stage13-workshop-preview`: placed a real foundation and Workbench, opened it with E, crafted rope by hand, loaded ingredients, completed a reinforced pickaxe at the Workbench, collected it by Shift-click and upgraded it from level 1 (160 durability) to level 2 (200). The Upgrade tab showed the next scaled cost and 240 maximum durability. The fixed station UI was checked at the default 1280 × 720 viewport; the panel scrolls vertically. Browser automation uses the RMB-look fallback; native pointer lock and extended movement/FPS testing remain manual checks. Automated tests are not a sustained GPU/frame-time benchmark. Existing Vite warnings about large Three.js/Rapier bundles remain. Stations process batches atomically and reserve output capacity up front rather than accepting jobs that wait for output space. Models use shared stylized parts and simple synthesized impact sounds, not bespoke animated characters or recorded forge audio. No electricity, conveyors, NPC workers, farming, trade or multiplayer is introduced.

![Workbench equipment upgrade after a completed craft](stage-13-workbench.png)
