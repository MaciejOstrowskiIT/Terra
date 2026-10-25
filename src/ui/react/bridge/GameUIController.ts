import {
  gameUIStore,
  type GameUISnapshot,
} from "./GameUIStore";

type Panel = Exclude<GameUISnapshot["activePanel"], "none">;

export type GameScreen =
  | { type: "playing" }
  | { type: "mainMenu" }
  | { type: "panel"; panel: Panel };

export class GameUIController {
  private screen: GameScreen = { type: "mainMenu" };

  getScreen(): GameScreen {
    return this.screen;
  }

  openPanel(panel: Panel): void {
    this.screen = { type: "panel", panel };
    gameUIStore.setActivePanel(panel);
  }

  closePanel(): boolean {
    if (this.screen.type !== "panel") return false;

    this.screen = { type: "playing" };
    gameUIStore.setActivePanel("none");

    return true;
  }

  togglePanel(panel: Panel): void {
    if (
      this.screen.type === "panel" &&
      this.screen.panel === panel
    ) {
      this.closePanel();
      return;
    }

    this.openPanel(panel);
  }

  openMainMenu(): void {
    this.screen = { type: "mainMenu" };
    gameUIStore.setActivePanel("none");
  }

  enterGame(): void {
    this.screen = { type: "playing" };
    gameUIStore.setActivePanel("none");
  }

  handleEscape(): "closed-panel" | "opened-menu" | "none" {
    if (this.closePanel()) return "closed-panel";

    if (this.screen.type === "playing") {
      this.openMainMenu();
      return "opened-menu";
    }

    return "none";
  }
}