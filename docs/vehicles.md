# Stage 19 — vehicles

Wooden boats and bicycles share definitions, seat ownership, fixed-step Rapier movement, streamed presentation and persistent state. No new dependencies or terrain generator changes are required.

## Playing

Craft **Wooden Boat** (60 Wood + 8 Fiber Rope, 15 s) or **Bicycle** (12 Iron Ingots + 8 Wood + 4 Fiber Rope, 20 s). Both use the existing hand-crafting queue. Open **B → Structures** and select the vehicle (next page if needed). Placement consumes one crafted item. Local development **Settings → Testing & sandbox → Items & free building** can grant either item directly.

- Boat: aim at water with clearance for the whole hull and at least about 0.5 m depth. **R** rotates the preview; LMB places it.
- Bicycle: aim at dry, solid terrain. The existing placement reach, support and obstruction checks apply.
- Look at a vehicle and press **E** to board. The first available seat is selected: driver first, then the boat's passenger seat.
- **W/S** propel forward/backward; **A/D** steer. Boats retain inertia and follow river currents.
- Bicycle: **Shift** pedals faster; **Space** brakes. Deep water suppresses propulsion.
- **E**, the HUD Exit button or the touch interaction control dismounts. Exit probes four positions beside the hull; when all are blocked the player remains mounted and receives an explanation.
- **Shift+E** while looking at a vehicle packs it into the owner's inventory. It must be empty, almost stationary (below 0.75 m/s) and within reach, with no obstruction. A full backpack leaves the vehicle intact. Damage is retained in item metadata and restored when placed again. The multiplayer server performs all checks; repeated commands cannot grant extra items. This shortcut currently requires a keyboard.
- A passenger cannot steer. After the driver leaves, the passenger can exit/re-enter to take the driver's seat.

Walking, swimming and ladders resume through the existing player controller after exiting. Harvesting, combat, fishing and building input are disabled while riding. Normal survival needs continue.

## Modules and extension points

| File | Responsibility |
| --- | --- |
| `src/vehicles/VehicleRegistry.ts` | Validated LAND/WATER/AIR definitions: motion strategy, model, speed, acceleration, steering, mass, drag, durability, energy kind, hull and seats |
| `src/vehicles/VehicleController.ts` | Shared fixed-step movement, authoritative boarding/exiting, bounded activation, collision damage, rider transforms; compatibility exports for strategy registration |
| `src/vehicles/VehicleStrategyRegistry.ts` | Headless movement registry, optional preparation hooks and shared strategy contracts |
| `src/vehicles/vehicle/wooden-boat/{Definition,Model,Strategy}.ts` | Boat parameters, merged model and paddling/buoyancy strategy |
| `src/vehicles/vehicle/bicycle/{Definition,Model,Strategy}.ts` | Bicycle parameters, merged model, pedalling and ground-support probes |
| `src/vehicles/VehiclePhysics.ts` | Matching kinematic Rapier hull, shape sweeps, safe-exit probes and disposal |
| `src/vehicles/VehicleTransform.ts` | Shared yaw/pitch/roll quaternion and full 3D seat transform, without rendering dependencies |
| `src/vehicles/VehicleStore.ts` | Versioned state and seed-scoped IDs; no transient seat reservations in saves |
| `src/vehicles/VehicleModels.ts` | Model factory registry and built-in registration; existing public exports preserved |
| `src/vehicles/VehicleModelBuilder.ts` | Shared coloured geometry assembly; geometry caching remains in VehicleWorld |
| `src/vehicles/VehicleWorld.ts` | Nearby models, query-only interaction sensors, client interpolation and shared resource cleanup |
| `src/ui/react/features/vehicles/VehicleHUD.tsx` | Throttled React speed/durability/seat/exit presentation, owned by WorkspaceCoordinator |

The existing placement service allocates a stable ID and consumes inventory through its normal transaction. It commits a moving vehicle record rather than a static building. Buildings, resource harvesting and world generation stay separate.

To add a bundled vehicle, create `src/vehicles/vehicle/<name>/Definition.ts`, `Model.ts` and `Strategy.ts`. Register its definition in `VehicleRegistry.ts`, its model factory in `VehicleModels.ts` and its motion function in `VehicleStrategyRegistry.ts`. No changes to `VehicleController.ts` are needed. Model imports remain client-only; strategies and definitions have no rendering dependency. Cross-references to registry contracts use erased type imports, avoiding runtime circular dependencies.

`registerVehicleStrategy(id, step, prepare?)` retains the original two-argument API. The optional preparation function receives the mutable motion context, centre ground hit, physics, terrain generator and collision-query counter. Use it for vehicle-specific support probes before movement; bicycle probes live entirely in its `Strategy.ts`. The controller still applies shared collision sweeps, speed limits, damage and seat updates. Registration happens once; there are no per-frame registration scans or extra physics probes. IDs (`wooden-boat`, `bicycle`), model keys (`boat`, `bicycle`), strategy keys (`paddles`, `pedals`) and save schema remain unchanged.

Trusted, bundled extensions can register `registerVehicleStrategy(id, strategy)` and `registerVehicleModel(id, factory)`, then a `VehicleDefinition`. A strategy receives mutable authoritative vehicle state, WaterVolume, collision floor/slope, movement buttons, camera yaw/pitch and dt. It sets velocity/attitude; the core performs collision movement and moves occupied seats. Pitch/roll and vertical velocity are supported by the shared transform and hull path. A future helicopter therefore adds its definition, geometry factory and flight strategy; the current system does not implement helicopter controls or flight mechanics. Cars/motorcycles can similarly supply their own land strategy/model. Fuel consumption, rotor/wheel physics and cargo interactions remain future work; `energy` identifies the intended energy model and both initial vehicles use `none`.

## Mod API

Unattended vehicles receive neutral movement input, including `jump: false`. Motion context exposes optional `driverPresent`; the bicycle strategy brakes when it is explicitly false. Other strategies must not interpret absence of a driver as a synthetic jump/climb command. Omitting the field remains compatible with existing direct strategy callers.

Models can pass an optional third `VehicleModelAnimation` argument to `registerVehicleModel`: a body geometry factory and separate pivoted parts with axis/speed. VehicleWorld shares their geometry/material, animates streamed parts using delta time and releases cached buffers on disposal. The two-argument registration API and complete static `vehicleGeometry(id)` preview remain available. Helicopter main/tail rotors use this path; their rotation never changes hull collision, seats or saved/networked attitude. Rotors currently spin at fixed visual speeds while streamed, without engine/RPM state. Helicopter A/D controls yaw; absolute camera heading is not a turn-axis input.

API 1 adds `api.vehicles.get/all/register/patch`, also available as manifest `content.vehicles.add/patch`. IDs use the existing `mod-id:name` namespace. JSON mods can reuse `boat`/`bicycle` models and `paddles`/`pedals` strategies; JSON never executes arbitrary controllers or model factories. For a placeable mod vehicle, register a **same-ID item** with `category: "placeable"`, `maxStack: 1`, `placeable: {kind: "vehicle", stage: 19}` and an optional crafting recipe. The building registry generates its placement binding. The first seat must be the sole driver seat; up to seven passengers are supported. Missing strategies cannot be placed. New strategies/models are explicit trusted source extensions loaded on the required client/server entry points.

Example manifest patch:

```json
{
  "apiVersion": 1,
  "id": "river-travel",
  "name": "River Travel",
  "version": "1.0.0",
  "content": {
    "vehicles": {"patch": {"wooden-boat": {"speed": 5, "steering": 1.2}}}
  }
}
```

## Multiplayer and persistence

Colyseus `vehicleEnter`/`vehicleExit` are sequenced, retry-safe gameplay commands. Enter validates distance, line of sight, collision readiness, player state and free seats. Only the reserved driver supplies input. The server steps the same strategies and Rapier hulls, publishes nearby transforms/durability and explicit seat reservations, and releases seats on death/disconnect. It never accepts client vehicle transforms, health or rewards. The current driver receives smoothed authoritative movement rather than speculative vehicle prediction; walking prediction resumes after exit. Remote vehicles interpolate shortest-arc yaw.

An optional `{version: 1, records: [...]}` vehicle field extends the existing world snapshot: IndexedDB offline, existing PostgreSQL JSONB transactions online. Position, velocity, yaw/pitch/roll, durability and owner persist; generated meshes and occupied seats do not. A restarted or reconnected player boards again. Existing saves default to no vehicles. Additive vanilla vehicle definitions/items/recipes are excluded from the legacy server world identity hash, while the complete handshake still verifies them, so an existing WORLD_ID remains usable without weakening client content checks. Existing mod-profile compatibility rules remain enforced.

Vehicles remain saved when their models/colliders unload. Destroyed vehicles remove their record and release passengers; no refund item is generated. Abandoned intact vehicles remain available instead of despawning or duplicating. The initial per-world safety cap is 128 vehicles.

## Performance and diagnostics

- Local vehicle poses interpolate between cached fixed-step snapshots using the same physics alpha as the rider camera. Snapshots are reused, cleared on restore/unload and excluded from saves/network payloads. Pausing freezes interpolation history. Steering lean uses damped angular speed, and remote pitch/roll interpolate alongside yaw. Regression coverage lives in `tests/vehicle-presentation.test.ts` (120/144/240 FPS with 60 Hz physics).
- One opaque merged model per visible vehicle; shared geometry/material per model, normal Three.js frustum culling, no shadow-casting vehicle lights.
- Models/interaction shapes stream within 240 m. Authoritative hulls activate within 96 m of **any server player**, or whenever occupied. Server simulation never depends on a local camera.
- Stationary bicycles sleep. Idle boats on still water sample at 2 Hz while sleeping; current-driven boats remain active. Terrain readiness stops movement before unloaded support.
- **F10 → Vehicles** shows active/sleeping/rendered vehicles, fixed-step CPU time and collision-query counters. Network diagnostics include the encoded `vehicles` traffic category and server vehicle physics metrics. Counters require the existing profiler to be enabled; no unmeasured FPS claim is made.

## Validation and current limits

`tests/vehicles.test.ts` covers real Rapier hulls, floating/current/turning, actual WaterVolume chunk-boundary traversal, bank collisions/damage, bicycle ramp riding/braking/deep-water restrictions, exclusive seats, blocked/distant boarding, disconnect cleanup, support gating/streaming, inventory placement, IndexedDB recovery, seed isolation, mod definitions, models and mounted reconciliation. `tests/vehicles-network.test.ts` uses real Colyseus clients and also runs against PostgreSQL, including full server restart. The full client suite and production client/server builds are part of validation.

Physics deliberately uses stable upright kinematic hulls rather than a full rigid-body buoyancy/wheel solver. There is no deliberate rollover/capsize simulation. There are no animated wheels/paddles or seated character animation yet. Boat models follow the simulation water level rather than shader wave peaks. Vehicle prediction under high network latency, new water/shore configurations, and dense player-built obstacle courses need further playtesting. Dynamic cargo, fuel/refuelling, repairs and vehicle weapon damage are not implemented; current durability damage comes from collisions. Vehicle placement initially targets water or dry terrain, not elevated building decks.

Validation after the per-vehicle module extraction: full suite **732 passed, 3 skipped**; client/server TypeScript checks and production builds passed. `tests/vehicle-architecture.test.ts` compares definitions and exact geometry-buffer hashes captured before extraction, verifies built-in strategy bindings and the original registration API. A custom AIR strategy test exercises preparation and movement through the unchanged shared controller. Existing tests cover real Rapier, Colyseus, IndexedDB and presentation interpolation. PostgreSQL-specific skipped tests were not rerun against a database for this refactor. Vite retains its existing large-bundle warning. No new browser or GPU frame-time benchmark was recorded.

Bicycle slope correction: two short ground probes spanning the hull plus 0.35 m of approach clearance derive the support plane. Pedal motion follows its tangent and blends chassis pitch/roll; the uphill speed penalty uses the actual travel direction. This replaces the centre-only downward spring that stalled the front collider. The existing 45-degree Rapier slope limit remains, and the new regression cases exercise 20/30/40-degree climbs, reverse climbing and rejection of a 60-degree face. Extra probes run only for active pedal-strategy vehicles, not sleeping/distant vehicles.
