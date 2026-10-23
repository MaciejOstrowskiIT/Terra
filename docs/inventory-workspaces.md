# Inventory and crafting station redesign

The shared single-player/multiplayer UI uses the existing inventory, equipment, crafting and station services. No save schema, networking messages, item IDs, slot addresses or gameplay operations were replaced.

## Main files

- `src/ui/InventoryUI.ts`: three-column inventory, recipe list/details, hand-only filtering and quantity stepper.
- `src/ui/WorkspaceParts.ts`: equipment diagram, live survival bars, material requirements and keyboard focus helper.
- `src/ui/ContainerUI.ts`: dedicated station workspace, existing shared transfers and labeled station slots.
- `src/ui/StationPanel.ts`: existing station action wiring, task selection, search and focus restoration.
- `src/ui/StationWorkspaceView.ts`: station presentation, result comparison, costs, queue and upgrade sections.
- `src/styles/90-workspaces.css`: scoped forest-green/gold appearance, internal scrolling and responsive layouts.
- `src/crafting/StationService.ts`: read-only `preview` and `available` methods delegate to the same reservation engine used by production.
- `tests/workspace-ui.test.ts`: read-only previews, reserved materials, repair and disabled/escaped UI states.

## Controls and behavior

TAB opens/closes inventory. ESC closes the active workspace. Keyboard input inside search/quantity/select controls keeps its field behavior; digits outside editable fields keep hotbar shortcuts. LMB moves a stack, RMB splits/places one, Shift-click performs the existing quick transfer, and drag moves/swaps stacks. The +/- buttons alter craft quantity. Queueing a successful order or selecting another recipe restores quantity to one.

Stations use the same inventory state as the backpack. Load missing ingredients moves only the missing quantities to the station's input slots. Required counts exclude ingredients reserved by queued jobs. Queueing checks material reservations, technology, output capacity and station tier through the existing crafting engine. Fuel can be added only when the definition accepts it. Unsupported reserved fuel slots stay hidden; save capacities are unchanged. Station upgrades remain a separate expandable section.

Repairs apply immediately and consume the existing proportional material costs. Their preview reflects partial repairs if a mod enables them. No artificial repair queue, repair duration or fuel requirement was added. The character diagram is lightweight SVG; actual equipped items and their durability use the live head/chest/legs inventory slots. Boots and backpack slots are not supported by the gameplay model and are not invented here.

## Validation

Targeted automated coverage includes inventory, station transactions, buildings and workspace presentation. Browser verification uses the actual components and services in an isolated local review world: stack splitting, Shift-click, drag to hotbar, hand crafting, quantity reset, empty search, material/fuel loading, furnace processing, immediate repair, station upgrade and modal close. Layouts are checked at 1920×1080, 2560×1440 and smaller viewports, including horizontal-overflow checks.

Screenshots: [Inventory](inventory-workspace-1920.png), [Station](station-workspace-1920.png).
