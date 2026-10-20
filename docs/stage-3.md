# Stage 3 — procedural resource gathering

Existing generated trees and boulders are now harvestable. The terrain algorithm, deterministic placements, renderer, physical player and frame-paced chunk streaming remain in place. No separate vegetation layer, inventory screen, crafting, combat or multiplayer was added.

## Gameplay

- Hold LMB within 3 m of a visible tree or boulder. Select **1 Hands**, **2 Stone Axe**, or **3 Stone Pickaxe**. Slots **4 Wood** and **5 Stone** show material quantities; **6** is empty.
- Axe: 40 tree / 8 rock damage per 0.55 s. Pickaxe: 10 tree / 50 rock per 0.60 s. Hands: 12 tree / 10 rock per 0.65 s. Switching items cannot reset the attack timer.
- Tree: 120 health, 30 total wood. Boulder: 150 durability, 24 total stone. Rewards are issued per hit, with cumulative rounding so the full yield is exact across mixed tools.
- Hits shake individual instance matrices and emit pooled chips. A destroyed tree falls visually for 2.2 s; rocks emit pooled fragments. The depleted instance/collider is removed immediately. Animated trees and debris are visual, non-solid effects.
- Normal mouse look uses Pointer Lock; if the browser refuses it, **RMB drag** looks while LMB remains reserved for gathering. Existing WASD, jump/crouch/sprint, E and F3 controls remain.

## Identity and chunk integration

`ResourceIdentity` combines an encoded seed, placement cell size, signed chunk coordinates, resource kind and the deterministic **candidate index before filtering**. Foliage and trunk map to one tree ID. Density expansion retains the same initial placement sequence. Terrain resolution changes do not affect placement IDs. Worker order, streaming and refresh cannot change resource identity.

Untouched vegetation stays in `InstancedMesh`. Resource metadata resolves Three.js `instanceId` into the ID. A Rapier ray rejects targets behind terrain, non-resource obstacles, beacons or nearer resources, while allowing the target's own conservative collider. Depletion changes only the relevant instance matrix entries and removes exactly one resource collider. On chunk re-creation, saved removals are filtered from both rendering and collision.

Resource placement gained only a `spawnIndex` field; no new PRNG draws or terrain-shape changes were introduced. The >1000-slot instance attribute path and one-chunk-per-frame attachment are retained to avoid shader-variant stutters.

## Persistence contract

`WorldMutationStore` has a sparse in-memory cache and a replaceable `MutationRepository`. The IndexedDB adapter uses database `terra-world-mutations`, schema version 1, store `worlds`, seed keys. The save contains `{ version, seed, mutations, resources, selectedSlot, loadout }`. Partial mutations include remaining/max health, cumulative awarded yield, configured total yield, kind and chunk coordinates. Procedural terrain and untouched resources are omitted.

Damage and rewards are stored in the same world record/transaction. Writes coalesce for 200 ms and flush on attack release, hidden-page transitions, seed changes and teardown. Transactions start synchronously when flush begins but are awaited asynchronously, keeping the render loop free. Status is visible; failed writes retain the dirty in-memory state for retry. Seed-load generations reject stale responses. Unsupported versions load a fresh state with a notice; malformed entries/items are sanitized.

Regenerate/respawn keep gathering progress. **Reset saved world progress** asks for the current seed's confirmation, cancels pending autosave, waits out an existing transaction, deletes only this seed, clears counters/loadout selection, and rebuilds the same untouched procedural world. It does not require a successful pre-reset save, so quota failures cannot prevent reset.

Saves are browser/origin-local; different ports/profiles have different stores. Concurrent writers for the same seed are not merged. A future authoritative service should accept/validate hit commands and run the shared pure harvesting rules on the server; replacing persistence alone does not make client damage authoritative.

## Performance

- Nearby instanced batches are raycast at 20 Hz, with an immediate recheck for actual hits.
- Static resources do not become independent meshes. Transient tree falls use eight pooled groups, with existing shared geometry/materials; debris uses one 128-piece instance pool with a stable 1024-slot attribute buffer.
- Effect shaders are compiled during loading. No debris rigid bodies are created. Eight reusable DOM elements display floating rewards.
- Hotbar icons are rebuilt only when their item changes. Counters update in the hit frame, durability at 20 Hz, and mutation summaries are cached between save revisions.
- All temporary effects, DOM listeners, resource maps, GPU instance buffers and resource colliders have explicit cleanup paths.

## Created files

| File                                    | Responsibility                                                       |
| --------------------------------------- | -------------------------------------------------------------------- |
| `src/resources/ResourceIdentity.ts`     | Resource kinds and stable placement IDs                              |
| `src/items/ItemDefinitions.ts`          | Item/tool data, damage, cooldowns, developer loadout                 |
| `src/persistence/WorldMutationStore.ts` | Sparse mutation cache, schema validation, async repository/IndexedDB |
| `src/resources/HarvestingRules.ts`      | Pure hit/reward rules and global cooldown                            |
| `src/resources/ResourceTargeting.ts`    | Instance raycasting and Rapier occlusion                             |
| `src/resources/GatheringSystem.ts`      | Input-to-hit integration, rewards, removal and effects               |
| `src/resources/HarvestEffects.ts`       | Bounded hit, falling tree and fragment pools                         |
| `src/debug/GatheringHUD.ts`             | Six slots, quantities, durability, save status and reward labels     |
| `tests/gathering.test.ts`               | Rule, persistence, mesh, collider and lifecycle tests                |
| `docs/stage-3.md`                       | This implementation record                                           |
| `docs/terra-stage-3.jpg`                | Verified browser screenshot                                          |

## Modified files

`src/core/Engine.ts`, `src/core/InputManager.ts`, `src/debug/DebugPanel.ts`, `src/world/types.ts`, `src/world/VegetationGenerator.ts`, `src/world/TerrainChunk.ts`, `src/world/ChunkManager.ts`, `src/physics/TerrainPhysicsManager.ts`, `index.html`, `src/style.css`, `package.json`, `package-lock.json`, and `README.md`.

The seed editor now stages its draft until regeneration, so typing a new seed cannot mix new chunk identities with the currently loaded save.

## Verification and remaining limits

61 tests pass, including the previous generation/physics tests. The strict TypeScript check and production build pass. New tests cover exact yields, tool differences, cooldown/slot switching, seed isolation, sparse atomic saves/reloads, async stale loads, malformed versions, write failures/retries, quota-safe reset, instance resolution, three occlusion layers, 3 m reach, single-instance hiding, collider deletion/recreation, reset restoration and bounded effects.

Browser QA used a separate test seed, gathered 30 wood and 24 stone, observed the collider count drop, refreshed successfully, switched between independent seed saves, and saved a partial 108/120 tree hit for +3 wood. The production WebGL 2 build also gathered a tree. A 390×844 viewport showed all slots without horizontal overflow. A 12-second flight check retained smooth streaming: final 1200-frame window max 25.1 ms, no frames over 50 ms on this machine.

Native Pointer Lock still requires a direct manual browser check because automation refuses it. Saves are local snapshots for one active writer per seed, with no remote backup or cross-tab merging. The active seed's entire sparse mutation ledger is cached; very large edited worlds may warrant per-chunk database records later. Water still has no swimming; leaf canopies, bushes, grass and animated debris are non-solid. No tool view-model, crafting, full inventory, enemies, building or multiplayer is included.
