# React UI architecture

All active game screens now render their layout with React. `index.html` contains only the application host. Existing gameplay services, save formats and server commands remain the source of truth.

## Entry points and boundaries

- `src/ui/react/shell/AppShell.tsx`: canvas host, main menu, settings host, HUD anchors and loading overlay. Mounts synchronously before Engine startup.
- `src/core/GameClientAPI.ts`: explicit live service/command contract and structural UI lifecycle ports. It imports no React components or concrete UI classes. Engine exposes services and commands without exposing itself.
- `src/ui/GameUICoordinator.ts`: owns single-player workspace/HUD creation, input bindings, loading presentation, settings, debug views, subscriptions and cleanup. `main.ts` constructs it separately and attaches its lifecycle interface to Engine before starting.
- `src/ui/MultiplayerUICoordinator.ts`: owns the network HUD, graphical controls, F8 diagnostics, test tools, DOM bindings and loader. Its `MultiplayerClientAPI` accepts server-command callbacks and read-only session context, while MultiplayerGame retains transport/prediction/world updates. HUD work remains capped at 10 Hz, and network report formatting runs only while visible. Late session/render callbacks stop after disposal.
- `src/ui/WorkspaceCoordinator.ts`: common inventory/skills/storage/campfire/survival lifecycle, Escape handling, input suspension, range closure and disposal. Multiplayer supplies server-command callbacks for item use/respawn and disables local progression grants.
- `src/ui/GamePresentation.ts`: browser presentation adapter owned by the coordinator, including seed URL, status fields and DOM event binding. Engine neither creates panels nor switches individual workspace views.
- `src/ui/GameSettings.ts`: lazy settings registration using a UI-owned context backed by GameClientAPI. Visible settings controls are React (`features/settings/SettingsWorkspace.tsx`). A detached lil-gui model preserves existing registration, validation, options and callbacks; its generated controls are never displayed. This compatibility model is intentionally retained rather than rewriting every subsystem's settings API.
- `src/ui/react/bridge/ViewStore.ts`: cached snapshots and subscriptions. `UIBindings.tsx` provides independent per-field subscriptions for existing HUD IDs. Updating FPS does not rerender inventory or the app shell.
- `src/ui/react/features/`: inventory/equipment, crafting, stations, storage, campfire, skills/perks, survival/death, building, touch controls, multiplayer, loading, world indicators and profiler views.
- `src/debug/exploration/WorldAtlas.tsx`: React atlas layout; existing worker generation and canvas pixel drawing remain unchanged.
- `src/profiling/PerformanceDevToolsUI.ts`: lazy compatibility export to the React profiler. Its tables use React reconciliation; graph pixels still use canvas. Detailed telemetry retains its existing bounded refresh cadence.

`InventoryUI`, `ContainerUI`, `StationPanel`, `CampfireUI`, `ProgressionUI`, `TouchControls` and HUD classes remain integration adapters. They own commands, authorization, focus, pointer capture and resource cleanup; React owns their displayed contents. Mount hosts may be created through DOM APIs, but no active screen is generated using `innerHTML`. Repeated item/building artwork uses trusted existing SVG asset strings inside React; user/mod text is ordinary escaped React content.

## Update and authority rules

### Settings refresh optimization

`features/settings/SettingsModel.ts` keeps stable per-folder and per-controller snapshots. A bounded 200 ms compatibility scan discovers added/removed/renamed controls and folder state, but reads values only for mounted controls with subscribers. It notifies only changed cells; the previous whole-tree JSON signature and global React revision are removed. Reopening settings synchronizes immediately. The detached lil-gui model still owns validation, option mapping, numeric clamping, colors and change/finish callbacks.

Memoized settings/folder views preserve unchanged inputs and focus. Closed folders render their title without mounting descendants. Search temporarily reveals matching descendants without changing `_closed`; clearing search returns to the previous layout. Color snapshots compare displayed hex values so in-place color edits remain observable. Dynamic options, numeric bounds, disabled/hidden flags, registration and removal remain supported. Timers, the visibility observer and subscriptions are released on disposal. No save format, gameplay settings or renderer behavior changes.

Local before/after capture: `blank`, WebGPU, development build, 1280×720, fresh page and default Generation/Rendering folders open. Settings idle; no builds/tests ran during capture. Durations differ, so capture totals must not be compared directly.

| Metric | Before | After |
| --- | ---: | ---: |
| Capture duration | 15.1 s | 24.6 s |
| Mounted controls, including collapsed folders | 198 | 26 |
| React settings commits | 71 | 2 |
| React settings mean render | 7.66 ms | 1.95 ms |
| React settings total render CPU | 543.6 ms | 3.9 ms |
| Mean compatibility scan | 0.21 ms | 0.09 ms |

Afterward, the two settings commits were initial mount and late registration; idle telemetry in closed folders no longer drove React updates. Only two after samples means its p95 is not a useful tail-latency benchmark. These results demonstrate reduced settings CPU work, not a guaranteed FPS gain or production benchmark. A browser check verified searching `wind`, changing/restoring its numeric override, clearing search without opening Weather workshop, and mounting/unmounting Camera controls (26 → 28 → 26). A stale Fast Refresh model instance required a page reload during development; the fresh final run produced no new UI errors.

Validation for this increment: **652 tests passed, 3 skipped**, TypeScript and production client build passed. Focused tests cover isolated notifications, inactive telemetry, reopen synchronization, lazy sections/search, late registrations, options/bounds, in-place colors, stable NaN values and disposal. Existing large Three/Rapier bundle warnings remain.

UI derives snapshots from existing services and sends the same commands as before. It never advances crafting jobs, grants multiplayer rewards, applies damage or writes world saves. Single-player and multiplayer share the React progression window. Multiplayer XP testing remains disabled. Inventory and container transfers retain existing atomic validation and cursor recovery.

Subscriptions update on revisions or existing bounded presentation cadences. Hand crafting/station progress has a separate subscription from recipe controls. Closed settings stop their model scan. Touch joystick movement and floating damage positions retain direct compositor transforms; canvas charts/maps and Three.js rendering are drawing systems, not React state updated per frame.

Inventory and hand crafting now use `WorldMutationStore.subscribeInventory`, filtered by inventory/crafting/progression revisions and action eligibility (selection, readiness, death, save errors). They no longer poll the global world revision every 100 ms. `EventViewBinding` batches synchronous events into one microtask after domain transactions complete, cancels pending refreshes on close/disposal, and lets immediate user-action renders consume redundant notifications. Hidden inventory subscribes only when opened. Its bounded counters (`notifications`, `refreshes`) measure event traffic without recording an unbounded history.

Queue timing and survival bars retain a 10 Hz presentation cadence; job reservations are copied only when the crafting revision changes. Unchanged recipe/equipment snapshots do not notify React. Multiplayer compares decoded authoritative inventory/crafting/progression payloads before restoring them, including durability, metadata and reservations; changed local read-model revisions still force authoritative recovery. This changes neither commands nor save schemas. Stations, storage and other existing adapters still use their bounded polling and are subsequent migration work.

Nested view roots are disposed before their containing layout. Listeners, timers, subscriptions, atlas workers and overlay hosts are cleaned up by the corresponding adapters. Loader readiness still depends on streaming, collision and GPU preparation, not an arbitrary display timer.

## Controls and preview

### UI CPU capture

1. Use **F10 → UI → Start / restart UI capture**. This capture is separate from the frame recording controls.
2. Close F10. Perform a repeatable 20–30 second sequence: inventory idle, recipe search/quantity changes, crafting, skills, storage/station interactions, settings. Keep the same seed, resolution and camera when comparing captures.
3. Reopen F10, choose **UI**, then **Stop UI capture**. Existing **JSON** export includes a `ui` section. Multiplayer exposes **UI performance → Start UI capture / Stop / show UI results / Download UI JSON** without requiring the offline profiler.

`adapter.*` measures synchronous main-thread wall time for workspace updates, snapshot preparation, settings scans and HUD adapters. It includes synchronous React work caused by those methods. `react.*` measures actual render duration reported by React Profiler for each root, including subscription-driven updates. The React callback count is commit count; it does not measure browser layout/paint, commit mutation cost, GPU work or all abandoned render attempts. Standard production React does not report these render durations; adapter timings still work there. Nested adapter rows and React rows overlap and must not be summed. Diagnostic profiler roots are excluded. Multiplayer diagnostic output is updated on explicit stop, avoiding a continuous reporting loop during capture.

Capture is disabled by default. Samples are bounded to 256 per operation, at most 96 operations and 128 counters. Mean/total/max use the complete capture; p95 uses its latest samples. Counters include inventory event coalescing/cancellation, shared `ViewStore` publications and guarded panel transitions. Restart clears previous results; Stop freezes elapsed time. Neither capture nor panel state modifies world/player saves or server authority.

A 21.1-second local development smoke capture on `blank` (inventory/search/settings, WebGPU, agent browser) recorded `react.SettingsWorkspace`: 54 commits, 307.3 ms total, mean 5.69 ms, p95 6.9 ms, max 9.8 ms. `react.EquipmentView` averaged 0.52 ms and `react.SurvivalWorkspace` 0.48 ms. This is evidence to prioritize settings renders, not an FPS comparison or a production/device guarantee. Automated timing tests use an injected clock to verify accounting, not to claim performance.

A second 43.4-second capture with settings held open recorded 213 settings commits: mean 6.16 ms, p95 7.3 ms, max 11.3 ms. The survival root averaged 0.50 ms. The separate settings model scan averaged 0.20 ms, suggesting that the React settings refresh deserves investigation before optimizing that scan.

### Unified gameplay panels

`WorkspaceCoordinator` registers inventory, skills, container/station and campfire adapters. The single-player coordinator adds settings, sandbox tools and profiler; multiplayer registers its settings/test tools. One guarded preflight closes the previous panel, recovers the cursor, suspends movement and publishes the active panel. A rejected cursor recovery consumes Escape and prevents the next panel opening. Failed container opens clear panel state and restore input. Switching panels does not resume gameplay between them. Self-closing diagnostic/tool panels report closure back to the coordinator. Death/reset uses forced closure without resuming a dead player. Input callbacks and measurement wrappers are restored during disposal.

Loading/death overlays and the nonmodal building preview remain driven by their existing lifecycle. The developer atlas retains its worker/canvas lifecycle; it is not a gameplay inventory workspace.

Existing controls remain: TAB inventory, K skills, B building, F9 profiler HUD, F10 profiler, Escape closes active workspaces. Settings search includes all registered folders and controls. Touch controls and automatic input-mode selection retain their existing input dispatch.

Open `/scripts/ui-preview.html` through Vite for disposable inventory/storage/workbench/repair/kiln/furnace/campfire fixtures. It runs actual domain services with in-memory storage, without Engine, physics or a renderer. **Advance 10s** advances fixture production. Reload resets fixture state. This entry is excluded from the production bundle and does not write normal saves.

After updating an already running Vite checkout, restart Vite and reload the page if it retains old `.ts` paths for modules now using `.tsx`.

## Validation and practical limits

UI capture/panel increment: **646 tests passed, 3 skipped**; TypeScript and client/server production builds passed. Tests cover capture bounds, wall-time accounting, stop/restart, instrument cleanup and JSON export, shared panel state, blocked cursor transitions, settings/Escape and invalid container targets. Browser smoke checks verified capture across F10 closure, inventory search, settings and Escape. An existing `waterFlowDepth` geometry warning appeared during startup; no new UI errors were observed. Large Three/Rapier bundle warnings remain.

Final focused capture/coordinator tests also passed **21/21**, including the real open/close callback contract for multiplayer test tools and no input resume during a settings-to-skills switch. Final TypeScript and client build passed after the multiplayer capture controls were added.

TypeScript, client production build and server production build pass. After coordinator extraction the full automated suite passed **634 tests**, with **3 skipped**. Final targeted UI/input/building checks and production client/server builds also pass. React-shell tests cover cached subscription cleanup, escaped binding data, stable canvas/HUD targets and the Engine/view boundary.

Browser checks cover startup on `blank`, complete settings registration/search, actual sandbox item grants, inventory/station actions, skills, and profiler tables/controls. A manual two-client smoke check on a disposable in-memory `blank` server verified both clients ready, two nearby players, inventory/Escape, live network diagnostics and disabled server test tools; neither console reported errors. Physical touch devices and a full two-player combat/storage/reconnect session remain outside that smoke check. Automated network authority/reconnect tests are included in the full suite. No performance improvement is claimed from the migration alone. Existing large Three/Rapier production chunk warnings remain.

## Engine attachment and lifecycle

Inventory event increment: the full suite passed **640 tests**, with **3 skipped**, and client/server production builds passed. Focused event tests verify zero inventory refresh notifications across 100 unrelated survival changes or 100 unchanged multiplayer payloads, one refresh for a synchronous burst of inventory changes, post-commit crafting outputs/reservations, save error recovery, reload/death eligibility and close/disposal cleanup. Browser preview verified crafting reservation and completion with quantity reset to one and no console errors. These are update-count and correctness checks, not a CPU/GPU or FPS benchmark; no numerical FPS gain is claimed.

`main.ts` creates `Engine`, constructs `GameUICoordinator(engine.clientAPI())`, attaches it with `engine.attachUI(ui)`, and then awaits `engine.start()`. Attaching twice is rejected. Service getters are live because world/player services are initialized during start; UI mounts only after the mutation store, input, player and builder exist. The engine keeps simulation cadence, render loop, death/spawn decisions and platform lifecycle events. It calls semantic UI methods at the existing presentation update points.

Panel switches first recover/validate any occupied inventory or storage cursor. A rejected close keeps input suspended and consumes Escape. Forced death/world-reset closure closes skills as well as inventory/storage. Disposal restores input callbacks and releases UI before the engine disposes input and world services. Lazy settings imports check the coordinator/engine disposed state before creating resources. Tests cover these transitions, idempotent cleanup, disconnect closure and command delegation.

Multiplayer presentation increment: six coordinator tests cover mount/disposal idempotence, native listener cleanup, cursor-safe sandbox opening, server-command delegation, local graphics preferences, HUD cadence, lazy network reports and stale callback suppression. The client no longer contains `uiBindings`, displayed element lookups or concrete HUD/test-tool construction. Shared workspace closure does not resume input while the connection cannot enter gameplay.


Tablet input increment: `TouchLayout.tsx` owns touch action buttons, controlled preferences and the input-mode portal. `TouchControls.ts` retains pointer/input lifecycle and persistence, using typed React callbacks and a snapshot store rather than DOM select/slider/click listeners. The shared building wheel uses captured touch gestures and numeric sector hit-testing; inventory/stations and skills retain their existing React presentations. `97-tablet-input.css` adds explicit tablet layout and hybrid keyboard/touch HUD treatment. See [tablet guide](tablet-controls.md) for validation and physical-device limits.
