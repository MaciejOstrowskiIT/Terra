# Tablet input and responsive UI

## Keyboard cover / folio

1. Open **Controls** in the upper-right corner and select **Keyboard + touch look**.
2. Enter the world. **WASD** moves, **Space** jumps, **C** crouches/dives and **Shift** sprints. Drag a finger on the world to look around; Attack / Interact / Block remain available on screen.
3. Use **Touch controls** for the full joystick/action layout or **Mouse / keyboard** with a mouse. Automatic mode keeps touch support on coarse-pointer devices and switches the HUD to the hybrid layout when movement keys are used.

The selector stays available during gameplay. Changing modes restores canvas focus and resumes an already active game, avoiding the native select swallowing WASD. Android keyboard-cover events with missing/Unidentified physical codes fall back to the reported key; valid physical codes remain authoritative. Preferences keep the existing localStorage keys and accept the new additive `hybrid` value.

## Touch building wheel

Touch the ring, slide across sectors to preview their name, description and cost in the center, then release on a sector to select. Releasing in the center or outside the ring cancels selection; pointer cancellation does not select. Only the initiating pointer owns the gesture. Text selection, native touch scrolling and long-press callouts are disabled on the wheel. Mouse hover/click and keyboard arrows/Enter still work. The wheel measures its bounds once per gesture and performs a small numeric hit-test during sliding.

## Tablet layout and React ownership

`97-tablet-input.css` separates the top HUD/tools, bottom joystick/actions and centered hotbar for tablet widths 601–1600 CSS px, with shorter-landscape adjustments. Inventory and stations use bounded columns and scrolling rather than desktop minimum widths. Portrait and landscape share safe-area offsets. Hybrid mode hides the virtual joystick and keyboard movement buttons while retaining touch camera/actions.

Touch buttons, input-mode options, preferences, the building wheel, inventory/stations and skills presentation are React components. `TouchLayout.tsx` now owns the selector label/portal and all action/preference handlers; no select/slider/button listeners are attached imperatively by `TouchControls`. Existing TypeScript adapters retain pointer capture, movement intent, persistence and resource lifecycle. Creating a React host element does not make a second UI implementation.

Key files: `src/core/InputManager.ts`, `InputMode.ts`, `InputKey.ts`, `src/ui/TouchControls.ts`, `src/ui/react/features/touch/TouchLayout.tsx`, `src/ui/react/features/building/BuildingWheel.tsx`, `BuildingWheelGeometry.ts`, `src/styles/97-tablet-input.css`.

Validation: 669 tests passed, 3 skipped; client production build and server TypeScript check passed. Focused tests cover hybrid focus/resume, WASD without pointer lock, Android key normalization, mode compatibility, pointer ownership/cancellation and radial hit-testing. Browser checks cover a 1280×720 landscape viewport and an 800×1100 same-origin portrait preview, inventory and wheel layout, selecting hybrid/touch modes and actual WASD position changes. Physical Xiaomi Pad 7 / folio gestures and a real mobile browser remain unverified. Existing large Three/Rapier build warnings remain.
