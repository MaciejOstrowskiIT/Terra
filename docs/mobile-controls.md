# Mobile and tablet controls

The existing game remains first person. The reference images guide the forest-green/gold UI; they do not add a third-person camera or a new minimap.

## Controls

- Input mode selector on the world entry/pause screen: Automatic input, Touch controls, Mouse / keyboard. Automatic detects `any-pointer: coarse`; responsive layout uses viewport media queries rather than user-agent strings. The manual choice also supports hybrid devices.
- Left joystick: analog movement; push past 92% to request the existing stamina-limited sprint.
- Drag the uncovered world canvas: look around with existing camera smoothing, inversion and pitch limits.
- Right buttons: hold Attack to draw a bow or use the current tool; Interact; hold Jump to ascend while swimming; Crouch / Dive. Single-player additionally exposes its existing Dodge and Block actions. Those two actions are hidden in multiplayer because its current input protocol does not implement them.
- Pack, Build, Skills and Menu buttons reuse existing game callbacks. Existing construction palette, rotation and foundation-height buttons remain usable; Attack confirms placement.
- Six hotbar buttons retain their real slot-selection handlers.
- Gear button: local look sensitivity (0.3–3) and joystick dead zone (0.05–0.4). These preferences and input mode are stored separately from world saves.

## Inventory and stations

Up to 600 CSS pixels, Inventory, Crafting and Equipment tabs switch the original mounted panels. The live survival strip remains above them. Inventory search and filters use actual item definitions. Touching a slot selects it and opens the details sheet without lifting the stack. Use Equip / quick move, Use item, Drop or Take amount; after taking a stack, tap a destination to place it. Mouse pick/place, split, drag and Shift-click remain available.

Station/storage screens have Your inventory and Station / storage tabs on phones. Touch a stack and use Quick transfer, Pick up stack or Split half, then tap a destination. This uses the existing atomic transfers, including server-authoritative commands in multiplayer. Production, fuel, repairs, upgrades and queues remain the existing station workspace. Tablets use split panels and desktop keeps its workspace layout. No dummy Recipes tab or unsupported station action is added.

Panels use `dvh`, safe-area insets, scroll containment and at least 44px action targets. The same canvas/render resize handlers continue to own renderer dimensions.

## Architecture

- `src/core/TouchState.ts`: analog state and independent action edges, separate from keyboard state.
- `src/ui/TouchControls.ts`: pointer ownership/capture, camera deltas, buttons and local preferences. Pointer moves update state and the joystick thumb without rebuilding DOM. Cancellation, resize, blur, overlays and disposal release captured pointers and clear held actions.
- `InputManager` merges touch intents with keyboard input; `PlayerController.readInput` passes analog axes to the same walking, ladder and swimming controller. `Interact` is a semantic touch intent consumed at existing single-player/multiplayer interaction sites.
- `MobileWorkspace.ts` switches presentation only. Inventory, crafting, persistence and networking services own all mutations.
- `src/styles/95-mobile.css` contains responsive overrides loaded after desktop workspaces.

No save migration, protocol extension, server reward path or renderer replacement is introduced.

## Validation and limits

Automated tests cover radial dead zone, unit-length axes, sprint, held/edge independence, existing controller integration, simultaneous joystick/look/attack ownership, cancellation, orientation reset and listener disposal. Existing inventory, station, bow, traversal and networking tests are included in the focused regression run.

Browser checks use actual UI components/services with disposable local IndexedDB data. Viewports: 390×844, 844×390, 820×1180, 1180×820 and 1920×1080. Checked inventory/station layout overflow, phone equipment, crafting queue and furnace ingredient/fuel/production operations; the actual WebGPU world was opened with the touch HUD.

Physical multi-finger operation and Safari/iOS address-bar, notch and on-screen-keyboard behavior still require verification on real devices. Browser viewport checks are not device or GPU performance benchmarks. The current game renderer can remain expensive on mobile hardware; this UI change does not claim stable mobile 60 FPS or change quality automatically. Multiplayer Dodge/Block remain an existing gameplay limitation.

Last implementation verification: 117 tests passed across 8 focused suites; client production build (including TypeScript) and server production build passed. Vite reports the existing large-bundle warning. Local Compose was rebuilt for the changed client/server.
