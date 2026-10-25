import { saveGraphicsPreferences } from "../core/AdaptiveResolution";
import { TestToolsSettings } from "../debug/TestToolsSettings";
import type { MultiplayerClientAPI } from "../network/MultiplayerClientAPI";
import { uiBindings } from "./react/bridge/UIBindings";
import { mountMultiplayerHUD } from "./react/features/multiplayer/MultiplayerHUD";
import { WorkspaceCoordinator } from "./WorkspaceCoordinator";
import { WorldLoadingScreen } from "./WorldLoadingScreen";

const modes = [
  "multiplayer-game",
  "exploring",
  "stage-three",
  "stage-six",
  "production-game",
];
/** Owns network-game presentation without owning transport, prediction or mutations. */
export class MultiplayerUICoordinator extends WorkspaceCoordinator {
  static get canvas(): HTMLCanvasElement {
    return document.querySelector<HTMLCanvasElement>("#world")!;
  }
  readonly startup = new WorldLoadingScreen();
  private hud?: ReturnType<typeof mountMultiplayerHUD>;
  private tools?: TestToolsSettings;
  private events = new AbortController();
  private mounted = false;
  private released = false;
  private restoreHint?: () => void;
  private nextHUD = 0;
  constructor(private readonly api: MultiplayerClientAPI) {
    super(api);
  }
  mount(): void {
    if (this.released) throw new Error("Multiplayer UI is disposed");
    if (this.mounted) return;
    this.mounted = true;
    this.measureUI(this, "updateHUD", "adapter.hud.multiplayer");
    this.tools = new TestToolsSettings(
      this.api.mutations,
      this.api.testing,
      () => {
        if (!this.preparePanel("settings")) return false;
        this.api.input.externalOverlay = true;
        return true;
      },
      () => {
        this.api.input.externalOverlay = false;
        this.panelClosed("settings");
      },
    );
    this.registerPanel("settings", {
      isOpen: () => this.tools?.isOpen ?? false,
      show: () => this.tools?.show(),
      hide: () => this.tools?.hide(),
    });
    document.body.classList.add(...modes);
    const previous = this.api.input.onLookHintChange;
    this.restoreHint = () => {
      this.api.input.onLookHintChange = previous;
    };
    this.api.input.onLookHintChange = (text) =>
      uiBindings.text("look-hint", text);
    this.hud = mountMultiplayerHUD({
      enter: () => {
        if (this.api.canOpenUI) this.api.input.lock();
      },
      disconnect: () => {
        void this.api.disconnect().finally(() => location.reload());
      },
      settings: () => this.tools?.show(),
      drop: () => this.api.dropConnection(),
      resync: () => this.api.resync(),
      graphics: this.api.world.config,
      changeGrass: (key, value) => {
        this.api.world.config[key] = value;
        saveGraphicsPreferences(this.api.world.config);
      },
      changeGraphics: (key, value) => {
        this.api.world.config[key] = value;
        this.api.world.applyAppearance();
        saveGraphicsPreferences(this.api.world.config);
      },
      forest: this.api.world.distant.vegetation,
      simulation: this.api.simulation,
    });
    const signal = this.events.signal;
    document
      .getElementById("open-inventory")
      ?.addEventListener("click", () => this.toggleInventory(), { signal });
    addEventListener(
      "keydown",
      (event) => {
        if (event.code === "F8" && !event.repeat) {
          event.preventDefault();
          this.hud?.toggleNetwork();
        }
      },
      { signal },
    );
  }
  status(state: string): void {
    if (this.released) return;
    uiBindings.text("mp-message", state);
    uiBindings.hidden("mp-recover", state !== "Disconnected");
  }
  updateHUD(
    time: number,
    fps: number,
    draws: number,
    triangles: number,
    ready: boolean,
  ): void {
    if (this.released || time < this.nextHUD) return;
    this.nextHUD = time + 100;
    const c = this.api,
      world = c.world,
      health = c.mutations.survival.stats,
      stamina = c.player.stats;
    uiBindings.text(
      "mp-graphics",
      `${fps} FPS · ${draws} draws · ${triangles} triangles · ${world.chunks.loadedCount} chunks + ${world.distant.patches.size} horizon · gen ${world.chunks.generationMs.toFixed(1)} / ${world.distant.generationMs.toFixed(1)} ms`,
    );
    uiBindings.style(
      "health-bar",
      "transform",
      `scaleX(${health.health / health.config.maxHealth})`,
    );
    uiBindings.attribute(
      "health-track",
      "aria-valuenow",
      String(Math.round(health.health)),
    );
    uiBindings.text("health-value", String(Math.round(health.health)));
    uiBindings.style(
      "stamina-bar",
      "transform",
      `scaleX(${stamina.stamina / stamina.config.maxStamina})`,
    );
    uiBindings.attribute(
      "stamina-track",
      "aria-valuenow",
      String(Math.round(stamina.stamina)),
    );
    uiBindings.text("stamina-value", String(Math.round(stamina.stamina)));
    uiBindings.text("movement-state", c.player.state);
    const fish = c.fishing;
    const message = ready
      ? `${c.connectionState} · ${c.nearbyPlayers} nearby players · ${c.player.state} · TAB pack · B build · ${fish && fish.phase !== "idle" ? `${fish.message} ${Math.round(fish.progress * 100)}%` : c.interactionHint}`
      : "Loading collision terrain…";
    uiBindings.text(
      "mp-message",
      message +
        ` · ${world.chunks.loadedCount} chunks + ${world.distant.patches.size} landscape · ${world.config.renderDistance * world.config.chunkSize} m`,
    );
    if (this.hud?.networkOpen) uiBindings.text("mp-network", c.networkReport());
  }
  renderingFailed(error: unknown): void {
    if (this.released) return;
    const detail = `Rendering error: ${String(error)}`;
    this.startup.fail(`${detail}. Reload to retry.`);
    uiBindings.text("mp-message", detail);
  }
  override dispose(): void {
    if (this.released) return;
    this.released = true;
    this.events.abort();
    this.restoreHint?.();
    this.startup.dispose();
    this.tools?.dispose();
    this.hud?.dispose();
    if (this.mounted) document.body.classList.remove(...modes);
    super.dispose();
  }
}
