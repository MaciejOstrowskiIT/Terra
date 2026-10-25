import type { GameClientAPI, GameUIRuntime } from "../core/GameClientAPI";
import { WorkspaceCoordinator } from "./WorkspaceCoordinator";
import { GamePresentation } from "./GamePresentation";
import { WorldLoadingScreen } from "./WorldLoadingScreen";
import { StatsHUD } from "../debug/StatsHUD";
import { SurvivalHUD } from "../debug/SurvivalHUD";
import { GatheringHUD } from "../debug/GatheringHUD";
import type { DebugPanel } from "../debug/DebugPanel";
import type { TestToolsSettings } from "../debug/TestToolsSettings";
import type { WaterDebugView } from "../water/WaterDebugView";
import type { WorldExplorationView } from "../debug/WorldExplorationView";
import type { AnimalDebugView } from "../wildlife/AnimalDebugView";
import type { MaterialKind } from "../resources/ResourceIdentity";
import { defaultConfig } from "../world/types";
export class GameUICoordinator
  extends WorkspaceCoordinator
  implements GameUIRuntime
{
  readonly view = new GamePresentation();
  readonly startup = new WorldLoadingScreen();
  private hud = new StatsHUD();
  readonly survivalHUD = new SurvivalHUD();
  private gatheringHUD!: GatheringHUD;
  panel!: DebugPanel;
  testTools!: TestToolsSettings;
  waterDebug?: WaterDebugView;
  exploration?: WorldExplorationView;
  animalDebug?: AnimalDebugView;
  animalMetrics?: { active: number; aiMilliseconds: number };
  private settingsLoad?: Promise<void>;
  private released = false;
  private binding?: AbortController;
  private initializedPresentation = false;
  private stopGrassStudy?: () => void;
  private restorePresentationInput?: () => void;
  constructor(private readonly api: GameClientAPI) {
    super(api);
  }
  override initialize(): void {
    super.initialize();
    if (this.initializedPresentation) return;
    this.initializedPresentation = true;
    if (this.api.config.seed === "blankgrass") {
      void import("./react/features/grass/GrassStudyPanel").then(
        ({ mountGrassStudyPanel }) => {
          if (!this.released)
            this.stopGrassStudy = mountGrassStudyPanel(
              this.api,
              () => this.startup.ready,
            );
        },
      );
    }
    this.registerPanel("settings", {
      isOpen: () => this.view.settingsOpen,
      show: () => {
        this.view.showSettings(true);
        void this.prepareSettings();
      },
      hide: () => this.view.showSettings(false),
    });
    this.registerPanel("diagnostics", {
      isOpen: () => this.api.profiling?.panel ?? false,
      show: () => this.api.profiling.togglePanel(),
      hide: () => {
        if (this.api.profiling?.panel) this.api.profiling.togglePanel();
      },
    });
    this.gatheringHUD = new GatheringHUD(this.api.mutations, (index) => {
      this.api.mutations.selectSlot(index);
      if (this.api.input.active) this.api.input.focusGame();
    });
    this.measureUI(this.hud, "update", "adapter.hud.stats");
    this.measureUI(this.survivalHUD, "update", "adapter.hud.survival");
    this.measureUI(this.gatheringHUD, "update", "adapter.hud.gathering");
  }
  get instrumentation() {
    return [
      { target: this.inventory, method: "update", name: "ui.inventory" },
      { target: this.containers, method: "update", name: "ui.storage" },
      { target: this.fire, method: "update", name: "ui.campfire" },
      { target: this.needs, method: "update", name: "ui.needs" },
      { target: this.hud, method: "update", name: "ui.stats" },
      { target: this.survivalHUD, method: "update", name: "ui.survival" },
    ];
  }
  bind(signal: AbortSignal): void {
    if (signal.aborted || this.released) return;
    this.binding?.abort();
    this.restorePresentationInput?.();
    const binding = (this.binding = new AbortController());
    signal.addEventListener("abort", () => binding.abort(), {
      once: true,
      signal: binding.signal,
    });
    const input = this.api.input,
      previousActive = input.onActiveChange,
      previousHint = input.onLookHintChange;
    this.restorePresentationInput = () => {
      input.onActiveChange = previousActive;
      input.onLookHintChange = previousHint;
    };
    input.onLookHintChange = (text) => this.view.setLookHint(text);
    input.onActiveChange = (active) => {
      if (active) this.api.metrics.reset();
      this.view.setActive(active);
    };
    this.view.bind(
      {
        explore: () => {
          if (this.api.canOpenUI) this.api.input.lock();
        },
        respawn: () => this.api.respawn(),
        inventory: () => this.toggleInventory(),
        regenerate: (seed) => {
          this.api.config.seed = seed || defaultConfig.seed;
          void this.api.regenerate();
        },
        settings: (open) => {
          if (open) this.openPanel("settings");
          else this.closeSettings();
        },
      },
      binding.signal,
    );
  }
  message(text: string): void {
    this.survivalHUD.message(text);
  }
  prepareDiagnostics(): boolean {
    return this.preparePanel("diagnostics");
  }
  diagnosticsClosed(): void {
    this.panelClosed("diagnostics");
  }
  inventoryNotice(text: string): void {
    this.inventory.message(text);
  }
  reward(amount: number, material: MaterialKind): void {
    this.gatheringHUD.reward(amount, material);
  }
  swing(): void {
    this.gatheringHUD.swing();
  }
  resetFeedback(): void {
    this.gatheringHUD?.clearFeedback();
  }
  refreshSurvival(): void {
    this.needs?.update(1);
  }
  syncSeed(seed: string): void {
    this.panel?.setSeed(seed);
    this.view.setSeed(seed);
  }
  tick(dt: number, gatheringEnabled: boolean): void {
    const c = this.api;
    this.animalDebug?.update(dt, c.animals);
    this.exploration?.update(dt);
    this.waterDebug?.update(dt, c.world, c.player, c.water);
    if (this.animalMetrics) {
      this.animalMetrics.active = c.animals.active.size;
      this.animalMetrics.aiMilliseconds =
        Math.round(c.animals.averageAI * 100) / 100;
    }
    this.gatheringHUD.update(dt, c.gathering, gatheringEnabled);
    this.updateWorkspaces(dt);
  }
  renderHUD(dt: number, simulationDelta: number): void {
    const c = this.api;
    this.hud.update(dt, c.camera, c.renderer, c.world, c.controls, c.metrics);
    this.survivalHUD.update(
      simulationDelta,
      c.player,
      c.physics,
      c.interaction,
      c.flying,
      c.config.chunkSize,
    );
  }

  prepareSettings(): Promise<void> {
    return (this.settingsLoad ??= this.buildSettings().catch((error) => {
      if (this.released || this.api.disposed) return;
      this.settingsLoad = undefined;
      this.panel?.dispose();
      this.testTools?.dispose();
      this.waterDebug?.dispose();
      this.exploration?.dispose();
      this.animalDebug?.dispose();
      this.waterDebug = undefined;
      this.exploration = undefined;
      this.animalDebug = undefined;
      this.message(`Unable to load settings: ${String(error)}`);
    }));
  }
  settingsContext() {
    const owner = this;
    return {
      get disposed() {
        return owner.released || owner.api.disposed;
      },
      get panel() {
        return owner.panel;
      },
      set panel(value: GameUICoordinator["panel"]) {
        owner.panel = value;
      },
      get view() {
        return owner.view;
      },
      get config() {
        return owner.api.config;
      },
      get controls() {
        return owner.api.controls;
      },
      get regenerate() {
        return owner.api.regenerate;
      },
      get world() {
        return owner.api.world;
      },
      get quality() {
        return owner.api.quality;
      },
      get weather() {
        return owner.api.weather;
      },
      get testTools() {
        return owner.testTools;
      },
      set testTools(value: GameUICoordinator["testTools"]) {
        owner.testTools = value;
        owner.registerPanel("testing", {
          isOpen: () => value.isOpen,
          show: () => value.show(),
          hide: () => value.hide(),
        });
      },
      prepareTestTools: () => {
        if (!owner.preparePanel("testing")) return false;
        owner.api.input.externalOverlay = true;
        return true;
      },
      testToolsClosed: () => {
        owner.api.input.externalOverlay = false;
        owner.panelClosed("testing");
      },
      get mutations() {
        return owner.api.mutations;
      },
      get inventoryUI() {
        return owner.inventory;
      },
      get containerUI() {
        return owner.containers;
      },
      get skillsUI() {
        return owner.skills;
      },
      get uiController() {
        return owner.controller;
      },
      get fireUI() {
        return owner.fire;
      },
      get builder() {
        return owner.api.builder;
      },
      get flying() {
        return owner.api.flying;
      },
      get toggleFly() {
        return owner.api.toggleFly;
      },
      get input() {
        return owner.api.input;
      },
      get player() {
        return owner.api.player;
      },
      get underground() {
        return owner.api.underground;
      },
      get camera() {
        return owner.api.camera;
      },
      get physicsDebug() {
        return owner.api.physicsDebug;
      },
      get profiling() {
        return owner.api.profiling;
      },
      get waterDebug() {
        return owner.waterDebug;
      },
      set waterDebug(value: GameUICoordinator["waterDebug"]) {
        owner.waterDebug = value;
      },
      get scene() {
        return owner.api.scene;
      },
      get survivalHUD() {
        return owner.survivalHUD;
      },
      get inspectWater() {
        return owner.api.inspectWater;
      },
      get inspectSpring() {
        return owner.api.inspectSpring;
      },
      get beginSpawn() {
        return owner.api.beginSpawn;
      },
      get exploration() {
        return owner.exploration;
      },
      set exploration(value: GameUICoordinator["exploration"]) {
        owner.exploration = value;
      },
      get inspectPlacedBuilding() {
        return owner.api.inspectPlacedBuilding;
      },
      get combat() {
        return owner.api.combat;
      },
      get respawn() {
        return owner.api.respawn;
      },
      get look() {
        return owner.api.look;
      },
      get approachResource() {
        return owner.api.approachResource;
      },
      get resetSavedWorld() {
        return owner.api.resetSavedWorld;
      },
      get createVerticalDemo() {
        return owner.api.createVerticalDemo;
      },
      get inspectBuildingSite() {
        return owner.api.inspectBuildingSite;
      },
      get completeTestShelter() {
        return owner.api.completeTestShelter;
      },
      get animalDebug() {
        return owner.animalDebug;
      },
      set animalDebug(value: GameUICoordinator["animalDebug"]) {
        owner.animalDebug = value;
      },
      get animals() {
        return owner.api.animals;
      },
      get animalMetrics() {
        return owner.animalMetrics;
      },
      set animalMetrics(value: GameUICoordinator["animalMetrics"]) {
        owner.animalMetrics = value;
      },
      get feetPosition() {
        return owner.api.feetPosition;
      },
      get food() {
        return owner.api.food;
      },
    };
  }
  private async buildSettings(): Promise<void> {
    const { buildGameSettings } = await import("../ui/GameSettings");
    await buildGameSettings(this.settingsContext());
  }
  override dispose(): void {
    if (this.released) return;
    this.released = true;
    this.stopGrassStudy?.();
    this.binding?.abort();
    this.restorePresentationInput?.();
    this.startup.dispose();
    this.panel?.dispose();
    this.testTools?.dispose();
    this.waterDebug?.dispose();
    this.exploration?.dispose();
    this.animalDebug?.dispose();
    this.gatheringHUD?.dispose();
    super.dispose();
  }
}
export type GameSettingsContext = ReturnType<
  GameUICoordinator["settingsContext"]
>;
