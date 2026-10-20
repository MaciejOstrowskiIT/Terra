# Stage 5 — modular base building

Implemented and verified 19 October 2026. This extends the existing terrain, first-person Rapier controller, resource gathering, inventory, crafting, equipment and IndexedDB world record. No UI framework or external art assets were added.

## Player controls

| Input                   | Action                                                            |
| ----------------------- | ----------------------------------------------------------------- |
| B                       | Enter / leave building mode                                       |
| LMB                     | Place one piece per press; never harvest in building mode         |
| R                       | Rotate a free piece or cycle compatible authored connectors       |
| Wheel                   | Previous / next piece                                             |
| RMB                     | Cancel placement; an RMB drag still controls the fallback camera  |
| Escape                  | Dismiss demolition confirmation, then exit building mode          |
| V while building        | Toggle demolition targeting                                       |
| LMB while demolishing   | Review health, refund and dependent collapse in a confirmation    |
| E outside building mode | Toggle door/fire or open storage, within 3 m                      |
| Tab / Escape in storage | Close after safely returning the cursor stack                     |
| LMB / RMB in storage    | Pick/place/merge/swap; half-stack pickup or single-item placement |
| Shift + click / drag    | Transfer across inventories / move between addressed slots        |

The placement anchor is limited to 6 m. Green ghosts passed terrain, range, support, collision and inventory checks. Red ghosts explain their rejection. Costs show the required amount and the available unreserved balance. UI uses the existing dark green survival palette and readable type; the building menu remains below the crosshair and scrolls on short screens. Narrow screens use stacked container inventories.

## Construction and support

`BuildingRegistry` defines eleven types: nine timber modules plus the crafted storage box and campfire. Square decks have 3 m edges, triangle decks are equilateral with 3 m edges, walls/pillars rise 3 m, and stairs have twelve visible 25 cm treads. Deck surface is local Y=0; foundation footings extend 0.9 m below it. Costs match the Stage 5 specification and remain registry data. Storage/fire placement consumes one existing crafted item.

Socket types describe foundation edges, wall bases, upper wall edges, deck edges, corners, pillar tops, stair landings and doorway openings. `BuildingSnapping` aligns explicit local connector transforms to those sockets, rounds results to six decimal places and checks saved anchor consistency. R cycles the matching edge/corner connectors; wall/stair/pillar connectors rotate in 90° steps. R flips a door’s hinge side in 180° steps. Walls and doorways expose side and upper stacking sockets for direct wall-to-wall construction. Square and triangle wall corners allow their authored endpoint joints while coincident/overlapping walls remain rejected.

`StructureGraph` traverses explicit support IDs from terrain-anchored roots. Integrity is recalculated on construction/removal/load, never every frame. A dependent survives removal if another supported path remains. Cycles without a terrain root provide no support. Normal placement prevents unsupported pieces. Damaged/imported saves retain orphaned records and their goods instead of silently deleting them; they cannot support new construction.

Foundations require loaded dry terrain, normal Y ≥ 0.92, height spread ≤ 0.72 m and contact below their corners. Ground placeables require a level footprint with spread ≤ 0.18 m. A placeable on a deck must fit entirely within that supported square/triangle. Rapier tests reject the player, trees, boulders, beacon and occupied building volumes. Geometry used by the ghost is excluded from both physics and targeting.

## Graphics and physics lifecycle

All construction art is procedural: merged colored planks, joists, posts, braces, door hinges/handle, hipped roof rafters, tread nosings, box bands and campfire stones/logs. `BuildingGeometry` caches one merged geometry per type with a shared material. `BuildingRenderer` maintains one instanced batch per type, precompiles its initial variants and only rebuilds matrices on relevant state/relevance changes.

`BuildingPhysics` uses static compound/simplified shapes. A doorway has two sides and a header with a real gap. Triangle foundations and roofs use convex hulls. Stairs use a thin sloping surface connecting the visible treads plus two stringers, rather than a filled blocking wedge. The real character test climbs them onto the upper floor without jumping.

Door animation rotates the visual instance and its actual collider around the same hinge. A twelve-sample swept-arc check refuses toggles through the player, terrain obstacles or other pieces. Open doors permit passage; closed doors block it. Campfires have instanced animated flames and a pool of four nearest warm lights, with no shadows, fuel or cooking. Eight pooled collapse visuals fade/drop removed visible pieces without dynamic debris bodies.

A fixed 128 m cell index stores all saved structures independently of procedural chunk order. Physics activates the player's surrounding 3 × 3 cells; render relevance follows the camera and retains those physical pieces. Walking/flying away releases the corresponding instances/colliders; returning reconstructs them from stable records, without charging inventory or creating new IDs. All geometry, material, interaction-target and collider resources have teardown paths.

## Inventory, containers, demolition and saves

Storage reuses `InventoryState`, existing item definitions/instances, stack compatibility, durability, metadata and the player's global UID allocator. Each box exposes 18 slots; the shared player cursor is persisted. `InventoryTransfers` operates on cloned transaction drafts for pack, hotbar and containers. Reserved crafting slots cannot move or pay building costs. No parallel resource ledger was introduced.

Placement validates first, consumes all ingredients in one draft, creates one stable `b1:<encoded seed>:<sequence>` record and requests one coherent world save. Duplicate transforms are rejected before charging. Container transfers update both inventories together. Demolition recomputes the current support closure and capacity at confirmation time; it refunds 50% of the selected piece's raw materials, rounded down, and gives no refund for dependent collapse. The whole action is rejected if any affected box is nonempty or the full refund cannot fit. Storage goods are never silently dropped/deleted.

IndexedDB remains `terra-world-mutations` / `worlds`, database schema 1, with **world record schema 3**. One seed record contains inventory, crafting, resource changes and buildings, including health, support/snaps, door/fire state and box contents. Schemas 1 and 2 migrate in place while retaining materials, tools and queued jobs. Generated terrain meshes are never saved. Failed writes retain the complete in-memory state for retry; new building/container edits are blocked until **Settings → Resources & save → Save progress now** succeeds. A previously durable record therefore contains either the old inventory and old structures or the new complete transaction.

Saves are local to browser profile/origin/port. Concurrent writers to the same seed are not merged. There is no network authority, ownership, locking, cooking, fuel or combat damage against structures in this stage.

## Verification

- **137 tests pass**, including all 105 previous tests. TypeScript checks and the production build pass.
- Real Rapier tests cover player overlap, trees/solids, four house edges, triangle corners, walkable decks, blocking walls, doorway clearance, door sweep/passability and stair-to-floor traversal.
- Domain/integration tests cover exact costs, reserved ingredients, repeated clicks, support cycles/alternate paths, collapse, refund capacity, nonempty-box safety and complete collider cleanup.
- Two independent 2,000-operation randomized stress tests conserve quantities and unique instance IDs in the pack and across containers. Additional tests preserve tool metadata/durability, reject stale actions/full storage, and verify split/merge/quick transfers.
- Real IndexedDB tests reconstruct a new store, preserve containers/doors/fires and IDs, switch seeds, migrate both older schemas and recover coherently from a rejected write.
- A 500-piece render fixture uses two static batches. A separate 500-foundation fixture creates 500 colliders in one batch, runs 300 idle updates with **no rebuild**, then unloads all colliders. These are CPU/lifecycle tests, not a GPU frame-rate benchmark.
- Browser QA at `stage5-qa-1019` manually placed a rotated foundation, snapped doorway and door, a box on a second deck, and a lit fire on another deck. A checked workshop shortcut completed the house using normal costs/placement transactions. Reload restored all **12** records, both open doors, the lit fire, and **100 Wood** in the box with the original instance ID. Player inventory retained **710 Wood**. The blocked nonempty-box demolition dialog was reviewed and canceled; permanent demolition/collapse is exercised in isolated test fixtures.
- Production QA at `stage5-production-qa` placed a foundation, cycled selection with the wheel, canceled with RMB, completed a seven-piece house, opened the door and restored it in **WebGL 2**. Both backends produced no captured warnings/errors during the checked interactions. Native Pointer Lock remains a manual check; automation uses the existing RMB fallback.
- Responsive checks: building menu at 390 × 844, storage at 390 × 844 without horizontal overflow, plus a 1280 × 600 desktop check keeping the menu below the crosshair (Y=316 vs. Y=300). The browser viewport override is reset after testing.

### Local frame observation

In the production WebGPU session with a seven-piece house, 89 loaded terrain chunks, approximately 255K visible triangles and 82 draw calls, a 1,200-frame window reported **218 FPS average, P95 8.3 ms, maximum 16.8 ms, zero frames over 50 ms**. This is a local steady-scene observation at the test camera, not a guarantee for all hardware/seeds or a 500-piece GPU benchmark. Movement and interaction were also smoke-tested in WebGL 2. No new per-frame full graph traversal, static matrix upload, decorative rigid body or ghost geometry allocation was added.

The production bundler retains its existing size advisory for the Three/Rapier vendor chunks.

## Screenshots

![A completed wooden shelter with its door open](terra-stage-5.jpg)

![The shared-model storage interface after restoring its contents](terra-stage-5-storage.jpg)

## Building interaction corrections

Walls/doorways attach to existing wall sides and tops. R and the visible Rotate button change the preview, with its angle displayed. Free foundations expose ±10 cm height controls (PageUp/PageDown or Shift + wheel), up to +60 cm while retaining ground contact. Neighbouring snapped foundations share the same deck elevation. Escape closes inventory/storage directly back into play, consumes key repeats, and defers pointer capture until release to prevent the same key from reopening the overview. No tests were added or run for these follow-up changes, as requested.
