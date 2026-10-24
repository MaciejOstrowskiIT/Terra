# React UI migration

Keep gameplay, inventory transactions, crafting reservations, persistence and multiplayer authority in their existing services. React replaces presentation incrementally. No render-loop state updates or duplicate inventory model.

## Plan

1. **Workspace foundation (implemented):** React inventory shell/header/footer and reusable workspace header; explicit legacy islands retain working slots, equipment, drag/drop, mobile tabs and crafting. Engine handles input/closing, disposal unmounts the workspace. Skills already uses event-driven snapshots.
2. **Inventory presentation (slots/details/actions implemented):** React owns all 39 pack/hotbar/armor slots, selection visuals, tooltip, selected item details and action controls. A cached presentation snapshot publishes on existing UI revision/selection/filter updates; unchanged slots keep their object identity and memoized React components. Existing delegated command handlers still own split/move/quick-transfer/drag/drop/use and cursor return. Character portrait, survival indicators and derived-stat text remain in the shared legacy EquipmentPanel for now.
3. **Crafting and station presentation (hand crafting implemented):** React owns hand recipe search/categories/list/details, material requirements, quantity controls, craft availability/reasons and cancellable queue. The queue has a separate external-store subscription and updates through the existing 100 ms open-panel cadence; no additional timer or render-loop subscription. Existing handlers call the same crafting service/network adapter. Station repair/upgrade/fuel/output still await migration.
4. **HUD and remaining windows:** hotbar, survival/status/XP notifications, containers, campfire, menus and settings. Keep development tools lazy. Remove temporary development toolbar once launchers migrate.
5. **Complete migration:** validate keyboard/touch/focus, single-player and multiplayer/reconnects; remove legacy islands and unused templates/styles only once their consumers migrate. Compare frame time and allocations with panels closed/open.

## Current boundaries

- `src/ui/react/GameUI.tsx`: Skills overlay and development toolbar.
- `src/ui/react/features/inventory/mountInventoryWorkspace.tsx`: real React inventory chrome used by both existing single-player and multiplayer InventoryUI callers.
- `src/ui/react/components/WorkspaceHeader.tsx`: shared workspace heading/close control, using existing responsive CSS.
- `src/ui/react/components/LegacyIsland.tsx`: React owns only its empty host; the old controller owns appended DOM. No `dangerouslySetInnerHTML` or React reconciliation inside the island.
- `src/ui/react/features/inventory/InventoryViewStore.ts`: immutable presentation primitives, cached snapshots and stable unchanged slot references; no gameplay mutation API.
- `src/ui/react/features/inventory/InventoryPresentation.tsx`: one React root with portals into existing pack/hotbar/armor/details/actions/tooltip hosts, preserving IDs, delegated events, focus and mobile host reparenting. Unmounts before the outer workspace and removes subscriptions. Only existing trusted icon artwork uses HTML; item names/descriptions are React text.
- `src/ui/react/features/inventory/CraftingViewStore.ts`: derives hand recipes, material availability and queue timing from the existing crafting service; reading UI data never grants items or completes jobs.
- `src/ui/react/features/inventory/CraftingWorkspace.tsx`: React recipe browser/controls/material cards and independently subscribed queue; native command bindings retain their DOM targets during updates.
- `src/ui/InventoryUI.ts`: retains gameplay commands, filter/selection state and pointer/cursor handling. Its public API and transaction semantics are unchanged. The shared character/stat panel and station workspaces are **not yet rewritten in React**.

The workspace mounts synchronously once so existing startup queries can find controls. There are no new per-frame React updates. Close callbacks must route through the existing game controller; never directly hide a workspace while leaving a cursor transaction or input suspension behind.

## Verification per step

Run TypeScript and production build. For inventory changes check open/close with TAB/ESC, pending drop confirmation, occupied cursor, split/merge/shift-click/drag, mobile tabs, craft quantity reset, queue cancel/completion and multiplayer rejection/reconciliation. Skills checks include K, perk unlock, switching to inventory and cleanup on game disposal.

Inventory presentation increment: 48 focused tests passed (inventory transactions/persistence and React view snapshot tests), TypeScript and production build passed. Browser checks on `blank`: 30 pack + 6 hotbar + 3 armor slots, 100 wood split into 50/50, placement, shift-transfer into hotbar, pack search retaining hotbar visibility, close/reopen; no captured console errors. Multiplayer/touch/drag regression checks remain to be run; no new multiplayer authority code was introduced.

Hand crafting increment: 54 focused tests passed, TypeScript and production build passed. Browser checks: empty search results disable crafting, 5× Fiber Rope resets quantity to 1 and the following Stone Pickaxe queues as 1×. Service tests cover material reservation/cancellation, quantity validation, waiting/progress clamping and separate queue notifications. Multiplayer interaction and mobile layout checks remain outstanding.
