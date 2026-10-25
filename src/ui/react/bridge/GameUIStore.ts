export interface GameUISnapshot {
  activePanel:
    | "none"
    | "inventory"
    | "crafting"
    | "skills"
    | "settings"
    | "container"
    | "campfire"
    | "testing"
    | "diagnostics";
}

type Listener = () => void;

export class GameUIStore {
  private snapshot: GameUISnapshot = {
    activePanel: "none",
  };

  private listeners = new Set<Listener>();

  getSnapshot = (): GameUISnapshot => {
    return this.snapshot;
  };

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  setActivePanel(panel: GameUISnapshot["activePanel"]): void {
    if (this.snapshot.activePanel === panel) return;

    this.snapshot = {
      ...this.snapshot,
      activePanel: panel,
    };

    this.listeners.forEach((listener) => listener());
  }
}

export const gameUIStore = new GameUIStore();
