# Stage 4 — inventory, crafting and equipment

## Delivered behavior

The procedural survival game now has a 30-slot pack, six hotbar slots and an integrated crafting screen opened with Tab. It supports cursor pickup/place/swap, partial merges, right-click half splits and single placement, explicit transfer amounts, quick transfers, pointer-based drag/drop, durable instances, tooltips and a confirmation before permanent removal. Invalid operations leave state unchanged. Cursor items are part of persistence, so a reload cannot discard an item held by the UI.

The ItemRegistry defines wood, stone, fiber, stone axe, stone pickaxe, wooden club, campfire, wooden storage box and fiber rope. Hands are a virtual item for empty selected slots. Fresh worlds start empty; developer grants remain available. Existing deterministic bushes are harvestable for fiber without generating separate vegetation. Bushes remain non-solid.

Six recipes have configurable ingredient data, durations, output counts and category/station fields. All current recipes require no station. The inventory screen includes search, category filters, ingredient availability, batch quantity, errors, progress, serial queue and cancellation. Crafting continues while the pack is closed and catches up on return/reload.

The active hotbar item drives existing harvesting rules. Successful committed hits wear tools; broken tools are removed. A full pack rejects the hit atomically, including its damage and wear. Procedural axe, pickaxe and club models follow the camera, sway, switch and swing. They share materials, are built once and never enter physics or interaction queries.

## Domain and transaction boundaries

`InventoryService` owns 36 regular slots plus one persisted cursor slot. Instances have unique per-save monotonic UIDs, quantities, durability and optional metadata. Operations work on a cloned draft and commit synchronously only after validation. UI carries slot/instance identity; repeated stale drag operations cannot duplicate items. Partial stack transfers keep the remainder in the source. Definitions with durability have stack size one.

`CraftingService` reserves ingredient quantities in their existing slots and reserves exact output capacity. Whole participating slots are locked against ordinary UI/harvest changes; several jobs can reserve distinct quantities from the same ingredient stack. Output allocations can merge compatible existing outputs, use empty slots or use a slot completely consumed by that job. Maximum queue length is eight; maximum batch is ten. Jobs execute serially.

Ingredients are consumed **only at completion**, together with output insertion and job removal. Cancellation releases reservations rather than issuing refund stacks; completed jobs cannot refund. Canceling reschedules remaining jobs without restarting the active predecessor. Reload validates persisted allocations against sanitized item instances. Invalid jobs are discarded without consuming their still-present ingredients or minting outputs. Valid elapsed deadlines are processed once; crafting time uses wall-clock timestamps.

`WorldMutationStore` owns the inventory and crafting services and snapshots them with sparse resource mutations as a single version-2 per-seed IndexedDB record. Harvest damage/reward/wear and each craft completion are synchronous in-memory transactions before an asynchronous database flush. Queue changes also request immediate flushes. Ordinary UI rearrangements debounce for 200 ms, with close/hidden/seed-transition/teardown flushes. Failed saves retain the previous complete database record and dirty in-memory state for retry. As with the previous stage, an abrupt browser/process kill can lose the newest uncommitted transaction; it cannot split a saved reward from its saved resource damage or split craft consumption from output creation.

## Migration

Version 1 counters are converted to stacks once and saved as version 2 before migration returns. Legacy tool slots and selection are retained. Version 2 never reads legacy counters, so repeat loads cannot migrate twice. Legacy overflow is retained as an explicit recovery reserve with a UI claim action; no million-item array is allocated. Normal inventory capacity remains finite. Unknown item IDs, invalid stack quantities, duplicate UIDs and invalid/broken durability are removed during validation. Metadata is bounded and copied when instances move.

The IndexedDB database structure stays at version 1 because its existing `worlds` object store is unchanged; the **record schema** is version 2. No terrain buffers or untouched resources are stored. Save isolation remains by seed and browser origin. Concurrent same-seed writers are not merged; future multiplayer must validate inventory/crafting/hit commands server-side.

## Files

Created:

- `src/items/ItemRegistry.ts`, `src/items/ItemInstance.ts`
- `src/inventory/InventoryService.ts`, `src/inventory/InventoryPersistence.ts`
- `src/crafting/RecipeRegistry.ts`, `src/crafting/CraftingService.ts`
- `src/equipment/EquipmentService.ts`, `src/equipment/HeldItemRenderer.ts`
- `src/ui/InventoryUI.ts`, `src/ui/ItemIcons.ts`
- `tests/inventory.test.ts`
- `docs/stage-4.md`, `docs/terra-stage-4.jpg`, `docs/terra-stage-4-play.jpg`, `docs/stage-4-performance.json`

Updated:

- `src/items/ItemDefinitions.ts`, `src/persistence/WorldMutationStore.ts`
- `src/resources/ResourceIdentity.ts`, `src/resources/HarvestingRules.ts`, `src/resources/GatheringSystem.ts`, `src/resources/HarvestEffects.ts`
- `src/world/TerrainChunk.ts`, `src/core/Engine.ts`, `src/core/InputManager.ts`, `src/player/PlayerController.ts`
- `src/debug/GatheringHUD.ts`, `src/style.css`, `index.html`, `tests/gathering.test.ts`, `README.md`

## Verification

105 tests pass, including all prior generation/physics/gathering tests and a real instanced-bush lifecycle test. New coverage includes add/stack/capacity, move/swap/split/partial transfer, metadata and durability, cursor persistence, stale/repeated UI operations, 2000 deterministic mixed inventory actions, all six recipe costs, batch outputs, locked capacity, consumed-slot reuse, exact cancellation, shared ingredient reservations, malformed queue data, active/overdue crafting reloads, migration including legacy overflow, seed isolation, equipment switching, breakage and capacity-rejected hits. Strict TypeScript and production build pass.

Browser QA on a separate seed verified right-click splitting 100 wood into 50/50, single-item placement, quick move, actual pointer drag/drop, crafted equipment, queue persistence during refresh, two saved pickaxe outputs, cancellation of a ten-axe batch with unchanged balances, fiber harvesting and rope production. The drop confirmation was opened and dismissed with Escape, leaving the inventory open and the stack intact. While holding W with the inventory open, the player remained stationary apart from approximately 2.5 mm of normal ground-contact settling.

A crafted axe chopped a real generated tree for 30 wood, its durability bar changed from 80 to 77, and an existing bush yielded 10 fiber with hands. The three tool models were checked through equipment selection; crafting produced camp items without placing them. There were no warning/error console entries during these development-browser checks.

A local 1280 × 720 check while walking with a held pickaxe recorded 239.5 FPS, P95 4.3 ms and maximum 8.4 ms. Two four-second fast-streaming windows recorded 206–219 FPS, maximum 25.1 ms and zero frames over 50 ms, retaining 89–98 loaded chunks. These are local rolling-window observations, not a universal performance guarantee. Raw samples are in `stage-4-performance.json`.

Native Pointer Lock remains a manual check because browser automation refuses it; the existing RMB fallback was used. Building/placement, physical drops, world containers, NPCs, enemies, advanced combat, hunger/thirst and multiplayer are outside Stage 4.


Production WebGL 2 was tested against a real Stage 3 browser save: the prior 30 wood, removed tree, selection and tools migrated intact. Mining produced 24 stone; crafting a new axe survived a refresh while active, completed once, consumed 5 wood and 5 stone, and equipped successfully with a visible model. No warning/error console entries were observed. Responsive checks at 781 × 672 and 390 × 844 found no horizontal overflow; the final inventory capture also verifies the 1440 × 900 desktop layout.
