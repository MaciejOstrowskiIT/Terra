import { afterEach, expect, it, vi } from "vitest";
import type { WorkspaceClientAPI } from "../src/core/GameClientAPI";
const { Panel } = vi.hoisted(() => ({
  Panel: class {
    isOpen = false;
    allowClose = true;
    disposed = 0;
    updates = 0;
    id = "";
    containerId = "";
    onUse: (slot: number) => void = () => {};
    constructor(...readonlyArgs: unknown[]) {
      this.args = readonlyArgs;
    }
    args: unknown[];
    show(id = "") {
      this.isOpen = true;
      this.id = this.containerId = id;
    }
    hide(force = false) {
      if (!force && !this.allowClose) return false;
      this.isOpen = false;
      return true;
    }
    update() {
      this.updates++;
    }
    dispose() {
      this.disposed++;
    }
  },
}));
vi.mock("../src/ui/react/features/vehicles/VehicleHUD", () => ({ VehicleHUD: Panel }));
vi.mock("../src/ui/InventoryUI", () => ({ InventoryUI: Panel }));
vi.mock("../src/ui/ContainerUI", () => ({ ContainerUI: Panel }));
vi.mock("../src/survival/CampfireUI", () => ({ CampfireUI: Panel }));
vi.mock("../src/survival/SurvivalUI", () => ({ SurvivalUI: Panel }));
vi.mock("../src/progression/ProgressionUI", () => ({ ProgressionUI: Panel }));
import { WorkspaceCoordinator } from "../src/ui/WorkspaceCoordinator";
class TestCoordinator extends WorkspaceCoordinator {
  registerSettings(panel: { isOpen: boolean; show(): void; hide(): void }) {
    this.registerPanel("settings", {
      isOpen: () => panel.isOpen,
      show: () => panel.show(),
      hide: () => panel.hide(),
    });
  }
}
const live: WorkspaceCoordinator[] = [];
afterEach(() => {
  for (const ui of live.splice(0)) ui.dispose();
});
function fixture(multiplayer = false) {
  const input = {
    suspended: false,
    onToggleInventory: () => {},
    onToggleSkills: () => {},
    onCloseInventory: () => false,
    onEscape: () => false,
    release: vi.fn(),
    resumeAfterOverlay: vi.fn(() => {
      input.suspended = false;
    }),
  };
  const api = {
    input,
    mutations: {
      survival: { dead: false },
      buildings: {
        get: (id: string) =>
          id === "near" ? { position: [0, 0, 0] } : undefined,
      },
    },
    player: { position: { x: 0, y: 0, z: 0 }, stopMovement: vi.fn() },
    builder: { exit: vi.fn(), escape: vi.fn(() => false) },
    canOpenUI: true,
    flying: false,
    multiplayer,
    exitFlight: vi.fn(),
    stopCamera: vi.fn(),
    clearTarget: vi.fn(),
    respawn: vi.fn(),
    useItem: vi.fn(),
  };
  // Only presentation ports used by these tests are needed; no renderer/physics/server is instantiated.
  const ui = new TestCoordinator(api as unknown as WorkspaceClientAPI);
  live.push(ui);
  ui.initialize();
  const inventory = ui.inventory as unknown as InstanceType<typeof Panel>;
  return { ui, api, input, inventory };
}
it("closes one workspace on Escape and restores input", () => {
  const { ui, input } = fixture();
  input.onToggleInventory();
  expect(ui.inventoryOpen).toBe(true);
  expect(input.suspended).toBe(true);
  expect(input.onEscape()).toBe(true);
  expect(ui.inventoryOpen).toBe(false);
  expect(input.suspended).toBe(false);
  expect(input.onEscape()).toBe(false);
});
it("keeps an occupied cursor and input suspension when close is rejected", () => {
  const { ui, input, inventory } = fixture();
  ui.toggleInventory();
  inventory.allowClose = false;
  expect(input.onEscape()).toBe(true);
  expect(ui.inventoryOpen).toBe(true);
  expect(input.suspended).toBe(true);
  ui.toggleSkills();
  expect(ui.skills.isOpen).toBe(false);
  expect(ui.inventoryOpen).toBe(true);
  expect(ui.openContainer("near")).toBe(false);
  expect(ui.containerOpen).toBe(false);
});
it("switches inventory to skills with only one active panel", () => {
  const { ui, input } = fixture();
  ui.toggleInventory();
  ui.toggleSkills();
  expect(ui.inventoryOpen).toBe(false);
  expect(ui.skills.isOpen).toBe(true);
  expect(ui.controller.getScreen()).toEqual({ type: "panel", panel: "skills" });
  input.onToggleInventory();
  expect(ui.inventoryOpen).toBe(true);
  expect(ui.skills.isOpen).toBe(false);
});
it("forces death/reset cleanup without resuming a dead player", () => {
  const { ui, api, input, inventory } = fixture();
  ui.toggleInventory();
  inventory.allowClose = false;
  api.mutations.survival.dead = true;
  expect(ui.closeWorkspaces(true)).toBe(true);
  expect(ui.overlayOpen).toBe(false);
  expect(input.resumeAfterOverlay).not.toHaveBeenCalled();
  expect(input.onEscape()).toBe(true);
});
it("closes distant or deleted storage but retains nearby panels", () => {
  const { ui } = fixture();
  expect(ui.openContainer("near")).toBe(true);
  ui.updateWorkspaces(0.1);
  expect(ui.containerOpen).toBe(true);
  expect(ui.openFire("deleted")).toBe(true);
  expect(ui.containerOpen).toBe(false);
  ui.updateWorkspaces(0.1);
  expect(ui.fireOpen).toBe(false);
});
it("keeps multiplayer item use and respawn on the supplied command adapter", () => {
  const { ui, api } = fixture(true);
  ui.inventory.onUse(4);
  expect(api.useItem).toHaveBeenCalledWith(4);
  expect((ui.skills as unknown as InstanceType<typeof Panel>).args[3]).toBe(
    true,
  );
  const callback = (ui.needs as unknown as InstanceType<typeof Panel>)
    .args[1] as () => void;
  callback();
  expect(api.respawn).toHaveBeenCalledOnce();
});
it("allows closing inventory after a disconnect and refuses opening a new panel", () => {
  const { ui, api, input } = fixture(true);
  ui.toggleInventory();
  api.canOpenUI = false;
  ui.toggleInventory();
  expect(ui.inventoryOpen).toBe(false);
  expect(input.resumeAfterOverlay).not.toHaveBeenCalled();
  ui.toggleSkills();
  expect(ui.skills.isOpen).toBe(false);
});
it("initializes once, restores input callbacks and disposes each view once", () => {
  const { ui, input, inventory } = fixture();
  ui.initialize();
  expect(ui.inventory).toBe(inventory);
  const owned = input.onToggleInventory;
  ui.dispose();
  ui.dispose();
  expect(inventory.disposed).toBe(1);
  expect(input.onToggleInventory).not.toBe(owned);
  expect(() => ui.initialize()).toThrow("disposed");
});
it("tracks storage and campfire through the same active-panel state", () => {
  const { ui, input } = fixture();
  ui.openContainer("near");
  expect(ui.controller.getScreen()).toEqual({
    type: "panel",
    panel: "container",
  });
  ui.openFire("near");
  expect(ui.containerOpen).toBe(false);
  expect(ui.controller.getScreen()).toEqual({
    type: "panel",
    panel: "campfire",
  });
  expect(input.resumeAfterOverlay).not.toHaveBeenCalled();
  input.onEscape();
  expect(input.resumeAfterOverlay).toHaveBeenCalledOnce();
});
it("includes settings in cursor-safe switches, Escape and forced cleanup", () => {
  const { ui, input, inventory } = fixture();
  const settings = new Panel();
  ui.registerSettings(settings);
  ui.toggleInventory();
  inventory.allowClose = false;
  // Opening settings uses the same guarded route as all gameplay workspaces.
  const openSettings = () =>
    (ui as unknown as { openPanel(id: string): boolean }).openPanel("settings");
  expect(openSettings()).toBe(false);
  expect(settings.isOpen).toBe(false);
  inventory.allowClose = true;
  expect(openSettings()).toBe(true);
  expect(ui.inventoryOpen).toBe(false);
  expect(ui.overlayOpen).toBe(true);
  expect(input.resumeAfterOverlay).not.toHaveBeenCalled();
  expect(input.onEscape()).toBe(true);
  expect(settings.isOpen).toBe(false);
  expect(input.onEscape()).toBe(false);
  expect(openSettings()).toBe(true);
  ui.closeWorkspaces(true);
  expect(ui.overlayOpen).toBe(false);
});
it("restores input and clears active state after an invalid panel target", () => {
  const { ui, input } = fixture();
  const container = ui.containers as unknown as InstanceType<typeof Panel>;
  container.show = () => {
    container.isOpen = false;
  };
  expect(ui.openContainer("missing")).toBe(false);
  expect(ui.overlayOpen).toBe(false);
  expect(ui.controller.getScreen()).toEqual({ type: "playing" });
  expect(input.resumeAfterOverlay).toHaveBeenCalledOnce();
});
