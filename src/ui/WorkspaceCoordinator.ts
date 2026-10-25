import { VehicleHUD } from "./react/features/vehicles/VehicleHUD";
import type { WorkspaceClientAPI } from "../core/GameClientAPI";
import { InventoryUI } from "./InventoryUI";
import { ContainerUI } from "./ContainerUI";
import { CampfireUI } from "../survival/CampfireUI";
import { SurvivalUI } from "../survival/SurvivalUI";
import { ProgressionUI } from "../progression/ProgressionUI";
import { GameUIController } from "./react/bridge/GameUIController";
import type { GameUISnapshot } from "./react/bridge/GameUIStore";
import { uiPerformance } from "../profiling/UIPerformance";

type PanelID = Exclude<GameUISnapshot["activePanel"], "none" | "crafting">;
interface ManagedPanel {
  isOpen(): boolean;
  show(target?: string): boolean | void;
  hide(force: boolean): boolean | void;
}

/** Shared panel lifecycle and cursor-safe transitions for offline and network games. */
export class WorkspaceCoordinator {
  inventory!: InventoryUI;
  containers!: ContainerUI;
  fire!: CampfireUI;
  needs!: SurvivalUI;
  skills!: ProgressionUI;
  readonly controller = new GameUIController();
  private vehicleHUD?: VehicleHUD;
  private initialized = false;
  private disposedWorkspaces = false;
  private panels = new Map<PanelID, ManagedPanel>();
  private transitioning = false;
  private restoreMeasurements: (() => void)[] = [];
  private readonly originalInput: Pick<
    WorkspaceClientAPI["input"],
    "onToggleInventory" | "onToggleSkills" | "onCloseInventory" | "onEscape"
  >;
  constructor(protected readonly workspace: WorkspaceClientAPI) {
    // Input is created later in the single-player lifecycle, so read it in initialize.
    this.originalInput = {
      onToggleInventory: () => {},
      onToggleSkills: () => {},
      onCloseInventory: () => false,
      onEscape: () => false,
    };
  }
  initialize(): void {
    if (this.disposedWorkspaces)
      throw new Error("Workspace coordinator is disposed");
    if (this.initialized) return;
    const { mutations, input } = this.workspace;
    Object.assign(this.originalInput, {
      onToggleInventory: input.onToggleInventory,
      onToggleSkills: input.onToggleSkills,
      onCloseInventory: input.onCloseInventory,
      onEscape: input.onEscape,
    });
    this.initialized = true;
    this.vehicleHUD = new VehicleHUD(this.workspace.player, mutations.vehicles, () => this.workspace.exitVehicle());
    this.inventory = new InventoryUI(mutations, () => this.toggleInventory());
    this.inventory.onUse = (slot) => this.workspace.useItem(slot);
    this.containers = new ContainerUI(mutations, () => this.closeContainer());
    this.fire = new CampfireUI(mutations, () => this.closeFire());
    this.needs = new SurvivalUI(mutations, () => this.workspace.respawn());
    this.skills = new ProgressionUI(
      mutations,
      () => this.closeSkills(),
      () => this.toggleSkills(),
      this.workspace.multiplayer,
    );
    this.registerPanel("inventory", {
      isOpen: () => this.inventory.isOpen,
      show: () => this.inventory.show(),
      hide: (force) => this.inventory.hide(force),
    });
    this.registerPanel("skills", {
      isOpen: () => this.skills.isOpen,
      show: () => this.skills.show(),
      hide: () => this.skills.hide(),
    });
    this.registerPanel("container", {
      isOpen: () => this.containers.isOpen,
      show: (target) => this.containers.show(target!),
      hide: (force) => this.containers.hide(force),
    });
    this.registerPanel("campfire", {
      isOpen: () => this.fire.isOpen,
      show: (target) => this.fire.show(target!),
      hide: () => this.fire.hide(),
    });
    for (const [name, target] of [
      ["inventory", this.inventory],
      ["storage", this.containers],
      ["campfire", this.fire],
      ["needs", this.needs],
      ["skills", this.skills],
    ] as const) {
      for (const method of ["update", "render", "renderCrafting"])
        this.restoreMeasurements.push(
          uiPerformance.instrument(target, method, `adapter.${name}.${method}`),
        );
    }
    input.onToggleInventory = () => this.toggleInventory();
    input.onToggleSkills = () => this.toggleSkills();
    input.onEscape = () => this.closeActive();
    input.onCloseInventory = () => this.closeActive();
  }
  get inventoryOpen(): boolean {
    return this.inventory?.isOpen ?? false;
  }
  get containerOpen(): boolean {
    return this.containers?.isOpen ?? false;
  }
  get fireOpen(): boolean {
    return this.fire?.isOpen ?? false;
  }
  get overlayOpen(): boolean {
    for (const panel of this.panels.values()) if (panel.isOpen()) return true;
    return false;
  }
  protected suspend(): void {
    const c = this.workspace;
    c.builder.exit();
    if (c.flying) c.exitFlight();
    c.input.release();
    c.input.suspended = true;
    c.player.stopMovement();
    c.stopCamera();
  }
  protected resume(): void {
    if (this.workspace.canOpenUI && !this.workspace.mutations.survival.dead)
      this.workspace.input.resumeAfterOverlay();
  }
  protected registerPanel(id: PanelID, panel: ManagedPanel): void {
    this.panels.set(id, panel);
  }
  protected measureUI(target: object, method: string, name: string): void {
    this.restoreMeasurements.push(
      uiPerformance.instrument(target, method, name),
    );
  }
  /** Shared preflight for ordinary panels and panels with their own open callback. */
  protected preparePanel(id: PanelID): boolean {
    if (
      this.disposedWorkspaces ||
      !this.workspace.canOpenUI ||
      !this.panels.has(id)
    )
      return false;
    const screen = this.controller.getScreen();
    if (
      screen.type === "panel" &&
      screen.panel === id &&
      !this.panels.get(id)!.isOpen()
    )
      return true;
    if (!this.closeWorkspaces()) {
      uiPerformance.count("panels.rejected");
      return false;
    }
    this.suspend();
    this.workspace.clearTarget();
    this.controller.openPanel(id);
    return true;
  }
  protected openPanel(id: PanelID, target?: string): boolean {
    return uiPerformance.measure("panels.open", () => {
      if (!this.preparePanel(id)) return false;
      const panel = this.panels.get(id)!;
      const shown = panel.show(target);
      if (shown === false || !panel.isOpen()) {
        this.controller.closePanel();
        this.resume();
        uiPerformance.count("panels.failedOpen");
        return false;
      }
      uiPerformance.count("panels.opened");
      return true;
    });
  }
  /** Also called by panels that dismiss themselves with their own Escape listener. */
  protected panelClosed(id: PanelID): void {
    const screen = this.controller.getScreen();
    if (screen.type === "panel" && screen.panel === id)
      this.controller.closePanel();
    if (!this.transitioning && !this.overlayOpen) this.resume();
  }
  protected closePanel(id: PanelID, force = false): boolean {
    const panel = this.panels.get(id);
    if (!panel?.isOpen()) return true;
    const previous = this.transitioning;
    this.transitioning = true;
    try {
      if (panel.hide(force) === false) {
        uiPerformance.count("panels.rejected");
        return false;
      }
      uiPerformance.count("panels.closed");
    } finally {
      this.transitioning = previous;
    }
    this.panelClosed(id);
    return true;
  }
  closeSkills(): void {
    this.closePanel("skills");
  }
  closeContainer(): void {
    this.closePanel("container");
  }
  closeFire(): void {
    this.closePanel("campfire");
  }
  closeSettings(): void {
    this.closePanel("settings");
  }
  closeWorkspaces(force = false): boolean {
    const previous = this.transitioning;
    this.transitioning = true;
    try {
      for (const id of this.panels.keys())
        if (!this.closePanel(id, force)) return false;
      this.controller.closePanel();
      return true;
    } finally {
      this.transitioning = previous;
    }
  }
  closeActive(): boolean {
    for (const [id, panel] of this.panels) {
      if (panel.isOpen()) {
        this.closePanel(id);
        return true;
      }
    }
    if (this.workspace.mutations.survival.dead) return true;
    return this.workspace.builder.escape();
  }
  toggleInventory(): void {
    if (this.inventoryOpen) this.closePanel("inventory");
    else this.openPanel("inventory");
  }
  toggleSkills(): void {
    if (this.skills.isOpen) this.closeSkills();
    else this.openPanel("skills");
  }
  openContainer(id: string): boolean {
    return this.openPanel("container", id);
  }
  openFire(id: string): boolean {
    return this.openPanel("campfire", id);
  }
  updateWorkspaces(dt: number): void {
    this.vehicleHUD?.update(performance.now());
    this.inventory.update(dt);
    this.skills.update();
    this.containers.update(dt);
    this.fire.update(dt);
    this.needs.update(dt);
    if (this.fireOpen && this.outOfReach(this.fire.id)) this.closeFire();
    if (this.containerOpen && this.outOfReach(this.containers.containerId))
      this.closeContainer();
  }
  private outOfReach(id: string): boolean {
    const c = this.workspace;
    const piece = c.mutations.buildings.get(id);
    return (
      !piece ||
      Math.hypot(
        piece.position[0] - c.player.position.x,
        piece.position[1] - c.player.position.y,
        piece.position[2] - c.player.position.z,
      ) > 6
    );
  }

  dispose(): void {
    if (this.disposedWorkspaces) return;
    this.disposedWorkspaces = true;
    if (this.initialized)
      Object.assign(this.workspace.input, this.originalInput);
    for (const restore of this.restoreMeasurements.splice(0)) restore();
    this.panels.clear();
    this.vehicleHUD?.dispose();
    this.inventory?.dispose();
    this.skills?.dispose();
    this.containers?.dispose();
    this.fire?.dispose();
    this.needs?.dispose();
    this.controller.openMainMenu();
  }
}
