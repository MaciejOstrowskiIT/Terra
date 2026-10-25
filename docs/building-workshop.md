# Building workshop update

Open with **B**. A React radial picker displays cream segments, a terracotta highlight and a central preview with the piece name, description and material cost. Categories and pages of up to 12 sectors keep every registered piece reachable, including mod pieces. Hover/focus previews; click or Enter selects. On touch, slide a finger across the ring to preview, then release on a sector to select; releasing in the center/outside cancels. Native text selection is disabled on the wheel. Arrow keys move between sectors; Tab stays within the picker. Changing category does not change the equipped piece. After selection, the picker unmounts and a compact placement HUD remains beside the crosshair. No blur, world scan or per-frame wheel updates are used.

## Controls

- **LMB** places a valid preview; **R** cycles rotation/compatible anchors.
- **− / =** (the physical keys after `0`, beside Backspace) lower/raise a new foundation by **0.1 m**, up to **+3 m**. Numpad −/+, PageDown/PageUp and Shift+wheel also work. Palette buttons work with touch.
- Snapped foundations inherit the neighbour's deck height. Aim at free terrain to choose a different elevation; height controls deliberately do not break an existing aligned snap.
- For **Stairs**, aim at a floor edge and press **R** to switch between the bottom/upward anchor and the top/downward landing. The direction appears in the palette. Downward stairs are outside the chosen floor edge and require no pre-existing lower floor. They still need enough clearance and cannot bury the lower landing in terrain. Use Stair Opening Floor for an internal stairwell through a floor.
- **B** reopens the picker during placement. **RMB** exits building mode in one action, from either the picker or placement preview. **B / Escape / X / backdrop** closes only the picker without changing the selected piece. Escape then exits placement; the picker also has an explicit Exit building mode button. **V** toggles demolition during placement.
- Opening the picker releases the cursor, stops movement, hides the preview and suspends gameplay input. Selecting a segment clears pending clicks before resuming, so selecting never places a structure. The same controller/picker is used in single-player and multiplayer; placement and cost authority are unchanged.

## Geometry, collision and saves

`triangle-floor` is a thin equilateral triangular deck, with its own footprint, physics hull, floor/wall/pillar/stair sockets and rain-cover bounds. It uses the same batched building renderer and resource transactions as existing pieces. It costs 15 wood.

Raised foundations keep the existing deck geometry. Additional timber posts extend down to the sampled ground, in one instanced batch (and a separate preview batch). Matching post colliders leave usable space between supports instead of filling the entire raised volume. Total support depth is capped at 3.9 m, with the existing slope/uneven-ground checks retained. Materials/geometry are shared and the new batches are included in startup shader warmup.

Optional `foundationDepth` is derived from terrain on both client and server and persisted with the structure. The server also validates snapped foundations against terrain; clients do not submit trusted support dimensions. Legacy records without this field retain their original 0.9 m depth and original appearance. Existing snap IDs and transforms remain valid; the stairs' `top-landing` anchor is additive.

Placement recognizes authored deck/roof-to-wall/doorway/pillar/stair seating joints symmetrically, whichever element was built first. This fixes filling walls and doorways under an existing roof. It does not disable player, obstacle, duplicate-piece or actual building-overlap checks. A roof remains solid and does not automatically cut a stairwell.

Key files: `BuildingRegistry.ts`, `BuildingController.ts`, `BuildingPhysics.ts`, `BuildingRenderer.ts`, `BuildingGeometry.ts`, `BuildingHUD.ts`, `BuildingWorkspace.tsx`, `BuildingWheel.tsx`, `BuildingWheelGeometry.ts`, `96-building-workspace.css`, and server `AuthorityDomain.ts`.

Validation: full automated suite **664 passed, 3 skipped**. Focused building wheel, building, vertical access and workspace coordinator tests: **81 passed**. Client production build and server TypeScript check passed. Browser checks on `blank` cover opening B, triangle-floor selection, reopening B, category filtering, keyboard navigation, Enter selection, RMB reopening and Escape closing only the picker. No browser console errors were reported. No manual multi-client construction session or physical touch-device validation was performed for the radial-menu change. Existing large Three/Rapier bundle warnings remain.
