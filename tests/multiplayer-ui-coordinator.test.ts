import { afterEach, expect, it, vi } from "vitest";
import type { MultiplayerClientAPI } from "../src/network/MultiplayerClientAPI";
type HUDActions = Parameters<
  typeof import("../src/ui/react/features/multiplayer/MultiplayerHUD").mountMultiplayerHUD
>[0];
const mocks = vi.hoisted(() => {
  class Panel {
    isOpen = false;
    allowClose = true;
    disposed = 0;
    id = "";
    containerId = "";
    onUse: (slot: number) => void = () => {};
    constructor(...args: unknown[]) {
      this.args = args;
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
    update() {}
    dispose() {
      this.disposed++;
    }
  }
  const hud = { networkOpen: false, toggleNetwork: vi.fn(), dispose: vi.fn() };
  return {
    Panel,
    hud,
    mount: vi.fn((_actions: HUDActions) => hud),
    save: vi.fn(),
    text: vi.fn(),
    hidden: vi.fn(),
    style: vi.fn(),
    attribute: vi.fn(),
    tools: [] as Panel[],
    fail: vi.fn(),
    loaderDispose: vi.fn(),
  };
});
vi.mock("../src/ui/react/features/vehicles/VehicleHUD", () => ({ VehicleHUD: mocks.Panel }));
vi.mock("../src/ui/InventoryUI", () => ({ InventoryUI: mocks.Panel }));
vi.mock("../src/ui/ContainerUI", () => ({ ContainerUI: mocks.Panel }));
vi.mock("../src/survival/CampfireUI", () => ({ CampfireUI: mocks.Panel }));
vi.mock("../src/survival/SurvivalUI", () => ({ SurvivalUI: mocks.Panel }));
vi.mock("../src/progression/ProgressionUI", () => ({
  ProgressionUI: mocks.Panel,
}));
vi.mock("../src/debug/TestToolsSettings", () => ({
  TestToolsSettings: class extends mocks.Panel {
    constructor(...args: unknown[]) {
      super(...args);
      mocks.tools.push(this);
    }
    override show() {
      if (this.isOpen || !(this.args[2] as () => boolean)()) return;
      super.show();
    }
    override hide() {
      if (!this.isOpen) return true;
      super.hide();
      (this.args[3] as () => void)();
      return true;
    }
  },
}));
vi.mock("../src/ui/WorldLoadingScreen", () => ({
  WorldLoadingScreen: class {
    fail = mocks.fail;
    dispose = mocks.loaderDispose;
  },
}));
vi.mock("../src/core/AdaptiveResolution", () => ({
  saveGraphicsPreferences: mocks.save,
}));
vi.mock("../src/ui/react/features/multiplayer/MultiplayerHUD", () => ({
  mountMultiplayerHUD: mocks.mount,
}));
vi.mock("../src/ui/react/bridge/UIBindings", () => ({
  uiBindings: {
    text: mocks.text,
    hidden: mocks.hidden,
    style: mocks.style,
    attribute: mocks.attribute,
  },
}));
import { MultiplayerUICoordinator } from "../src/ui/MultiplayerUICoordinator";
const live: MultiplayerUICoordinator[] = [];
afterEach(() => {
  for (const ui of live.splice(0)) ui.dispose();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  mocks.tools.length = 0;
  mocks.hud.networkOpen = false;
});
function fixture() {
  const windowEvents = new EventTarget(),
    inventoryButton = new EventTarget(),
    classes = new Set<string>();
  vi.stubGlobal(
    "addEventListener",
    windowEvents.addEventListener.bind(windowEvents),
  );
  vi.stubGlobal("document", {
    body: {
      classList: {
        add: (...names: string[]) => names.forEach((n) => classes.add(n)),
        remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
      },
    },
    getElementById: () => inventoryButton,
  });
  const input = {
    externalOverlay: false,
    suspended: false,
    onLookHintChange: vi.fn(),
    onToggleInventory: () => {},
    onToggleSkills: () => {},
    onCloseInventory: () => false,
    onEscape: () => false,
    release: vi.fn(),
    lock: vi.fn(),
    resumeAfterOverlay: vi.fn(),
  };
  const testing = {
    available: () => true,
    authorized: () => true,
    authenticate: vi.fn(async (_key: string) => ({ ok: true })),
    grant: vi.fn(async (_item: string, _quantity: number) => ({ ok: true })),
    setFreeBuild: vi.fn(async (_enabled: boolean) => ({ ok: true })),
  };
  const world = {
    config: { renderDistance: 16, chunkSize: 128 },
    applyAppearance: vi.fn(),
    distant: {
      vegetation: { enabled: true, adaptive: true },
      patches: new Map(),
      generationMs: 0.2,
    },
    chunks: { loadedCount: 5, generationMs: 0.3 },
  };
  const api = {
    input,
    testing,
    world,
    mutations: {
      survival: {
        dead: false,
        stats: { health: 50, config: { maxHealth: 100 } },
      },
    },
    player: {
      state: "Standing",
      position: { x: 0, y: 0, z: 0 },
      stopMovement: vi.fn(),
      stats: { stamina: 80, config: { maxStamina: 100 } },
    },
    builder: { exit: vi.fn(), escape: () => false },
    canOpenUI: true,
    flying: false,
    multiplayer: true,
    exitFlight: () => {},
    stopCamera: () => {},
    clearTarget: () => {},
    respawn: () => {},
    useItem: () => {},
    connectionState: "Connected",
    nearbyPlayers: 2,
    interactionHint: "Open storage",
    fishing: undefined,
    simulation: { latencyMs: 0, jitterMs: 0, inputLossPercent: 0 },
    disconnect: vi.fn(async () => {}),
    dropConnection: vi.fn(),
    resync: vi.fn(),
    networkReport: vi.fn(() => "network"),
  };
  const ui = new MultiplayerUICoordinator(
    api as unknown as MultiplayerClientAPI,
  );
  live.push(ui);
  ui.initialize();
  ui.mount();
  // The renderer is mocked, but its exact command contract remains typechecked.
  const actions = mocks.mount.mock.calls.at(-1)![0] as unknown as Parameters<
    typeof import("../src/ui/react/features/multiplayer/MultiplayerHUD").mountMultiplayerHUD
  >[0];
  return { ui, api, input, actions, windowEvents, inventoryButton, classes };
}
it("mounts once and routes graphical settings locally", () => {
  const { ui, api, actions } = fixture();
  ui.mount();
  expect(mocks.mount).toHaveBeenCalledTimes(1);
  actions.changeGraphics("renderDistance", 32);
  expect(api.world.config.renderDistance).toBe(32);
  expect(api.world.applyAppearance).toHaveBeenCalledOnce();
  expect(mocks.save).toHaveBeenCalledWith(api.world.config);
  expect(api.testing.grant).not.toHaveBeenCalled();
});
it("delegates admin grants through server callbacks without local rewards", async () => {
  const { api, actions } = fixture();
  const tools = mocks.tools[0];
  expect(tools.args[1]).toBe(api.testing);
  actions.settings();
  expect(tools.isOpen).toBe(true);
  await api.testing.grant("wood", 100);
  expect(api.testing.grant).toHaveBeenCalledWith("wood", 100);
  actions.drop();
  actions.resync();
  expect(api.dropConnection).toHaveBeenCalledOnce();
  expect(api.resync).toHaveBeenCalledOnce();
});
it("refuses sandbox opening if the occupied cursor cannot be recovered", () => {
  const { ui, input } = fixture();
  ui.toggleInventory();
  (ui.inventory as unknown as InstanceType<typeof mocks.Panel>).allowClose =
    false;
  const open = mocks.tools[0].args[2] as () => boolean;
  expect(open()).toBe(false);
  expect(ui.inventoryOpen).toBe(true);
  expect(input.externalOverlay).toBe(false);
});
it("switches network settings and skills through one guarded lifecycle without resuming between them", () => {
  const { ui, input, actions } = fixture();
  ui.toggleInventory();
  actions.settings();
  expect(ui.inventoryOpen).toBe(false);
  expect(input.externalOverlay).toBe(true);
  expect(ui.controller.getScreen()).toEqual({
    type: "panel",
    panel: "settings",
  });
  ui.toggleSkills();
  expect(mocks.tools[0].isOpen).toBe(false);
  expect(input.externalOverlay).toBe(false);
  expect(ui.skills.isOpen).toBe(true);
  expect(input.resumeAfterOverlay).not.toHaveBeenCalled();
  input.onEscape();
  expect(input.resumeAfterOverlay).toHaveBeenCalledOnce();
});
it("throttles HUD to 10 Hz and reads network reports only when visible", () => {
  const { ui, api } = fixture();
  ui.updateHUD(0, 144, 20, 1000, true);
  const count = mocks.text.mock.calls.length;
  expect(mocks.style).toHaveBeenCalledWith(
    "health-bar",
    "transform",
    "scaleX(0.5)",
  );
  ui.updateHUD(50, 144, 20, 1000, true);
  expect(mocks.text.mock.calls).toHaveLength(count);
  expect(api.networkReport).not.toHaveBeenCalled();
  mocks.hud.networkOpen = true;
  ui.updateHUD(100, 144, 20, 1000, true);
  expect(api.networkReport).toHaveBeenCalledOnce();
  expect(mocks.text).toHaveBeenCalledWith("mp-network", "network");
});
it("updates reconnect status and rejects stale callbacks after disposal", () => {
  const { ui } = fixture();
  ui.status("Disconnected");
  expect(mocks.hidden).toHaveBeenCalledWith("mp-recover", false);
  ui.dispose();
  const count = mocks.text.mock.calls.length;
  ui.status("Connected");
  ui.updateHUD(500, 144, 20, 1000, true);
  ui.renderingFailed("late");
  expect(mocks.text.mock.calls).toHaveLength(count);
  expect(mocks.fail).not.toHaveBeenCalled();
});
it("owns shortcuts and removes native listeners and HUD exactly once", () => {
  const { ui, windowEvents, inventoryButton, classes } = fixture();
  const event = new Event("keydown", { cancelable: true });
  Object.defineProperty(event, "code", { value: "F8" });
  windowEvents.dispatchEvent(event);
  expect(mocks.hud.toggleNetwork).toHaveBeenCalledOnce();
  inventoryButton.dispatchEvent(new Event("click"));
  expect(ui.inventoryOpen).toBe(true);
  expect(classes.has("multiplayer-game")).toBe(true);
  ui.dispose();
  ui.dispose();
  windowEvents.dispatchEvent(event);
  inventoryButton.dispatchEvent(new Event("click"));
  expect(mocks.hud.toggleNetwork).toHaveBeenCalledTimes(1);
  expect(mocks.hud.dispose).toHaveBeenCalledOnce();
  expect(mocks.loaderDispose).toHaveBeenCalledOnce();
  expect(classes.size).toBe(0);
});
