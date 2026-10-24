# React UI architecture

All active game screens now render their layout with React. `index.html` contains only the application host. Existing gameplay services, save formats and server commands remain the source of truth.

## Entry points and boundaries

- `src/ui/react/shell/AppShell.tsx`: canvas host, main menu, settings host, HUD anchors and loading overlay. Mounts synchronously before Engine startup.
- `src/ui/GamePresentation.ts`: semantic presentation/platform adapter used by Engine. Owns browser UI bindings, seed URL and overlay modes. Engine no longer looks up rendered elements or writes UI templates.
- `src/ui/GameSettings.ts`: lazy settings registration using typed service/action context from Engine. Visible settings controls are React (`features/settings/SettingsWorkspace.tsx`). A detached lil-gui model preserves existing registration, validation, options and callbacks; its generated controls are never displayed. This compatibility model is intentionally retained rather than rewriting every subsystem's settings API.
- `src/ui/react/bridge/ViewStore.ts`: cached snapshots and subscriptions. `UIBindings.tsx` provides independent per-field subscriptions for existing HUD IDs. Updating FPS does not rerender inventory or the app shell.
- `src/ui/react/features/`: inventory/equipment, crafting, stations, storage, campfire, skills/perks, survival/death, building, touch controls, multiplayer, loading, world indicators and profiler views.
- `src/debug/exploration/WorldAtlas.tsx`: React atlas layout; existing worker generation and canvas pixel drawing remain unchanged.
- `src/profiling/PerformanceDevToolsUI.ts`: lazy compatibility export to the React profiler. Its tables use React reconciliation; graph pixels still use canvas. Detailed telemetry retains its existing bounded refresh cadence.

`InventoryUI`, `ContainerUI`, `StationPanel`, `CampfireUI`, `ProgressionUI`, `TouchControls` and HUD classes remain integration adapters. They own commands, authorization, focus, pointer capture and resource cleanup; React owns their displayed contents. Mount hosts may be created through DOM APIs, but no active screen is generated using `innerHTML`. Repeated item/building artwork uses trusted existing SVG asset strings inside React; user/mod text is ordinary escaped React content.

## Update and authority rules

UI derives snapshots from existing services and sends the same commands as before. It never advances crafting jobs, grants multiplayer rewards, applies damage or writes world saves. Single-player and multiplayer share the React progression window. Multiplayer XP testing remains disabled. Inventory and container transfers retain existing atomic validation and cursor recovery.

Subscriptions update on revisions or existing bounded presentation cadences. Hand crafting/station progress has a separate subscription from recipe controls. Closed settings stop their model scan. Touch joystick movement and floating damage positions retain direct compositor transforms; canvas charts/maps and Three.js rendering are drawing systems, not React state updated per frame.

Nested view roots are disposed before their containing layout. Listeners, timers, subscriptions, atlas workers and overlay hosts are cleaned up by the corresponding adapters. Loader readiness still depends on streaming, collision and GPU preparation, not an arbitrary display timer.

## Controls and preview

Existing controls remain: TAB inventory, K skills, B building, F9 profiler HUD, F10 profiler, Escape closes active workspaces. Settings search includes all registered folders and controls. Touch controls and automatic input-mode selection retain their existing input dispatch.

Open `/scripts/ui-preview.html` through Vite for disposable inventory/storage/workbench/repair/kiln/furnace/campfire fixtures. It runs actual domain services with in-memory storage, without Engine, physics or a renderer. **Advance 10s** advances fixture production. Reload resets fixture state. This entry is excluded from the production bundle and does not write normal saves.

After updating an already running Vite checkout, restart Vite and reload the page if it retains old `.ts` paths for modules now using `.tsx`.

## Validation and practical limits

TypeScript, client production build and server production build pass. The full automated suite passed **618 tests**, with **3 skipped**. Final targeted UI/input/building checks and production client/server builds also pass. React-shell tests cover cached subscription cleanup, escaped binding data, stable canvas/HUD targets and the Engine/view boundary.

Browser checks cover startup on `blank`, complete settings registration/search, actual sandbox item grants, inventory/station actions, skills, and profiler tables/controls. Physical touch devices and a manual two-player reconnect/interaction session still require device-level checks; automated network authority/reconnect tests are included in the full suite. No performance improvement is claimed from the migration alone. Existing large Three/Rapier production chunk warnings remain.
