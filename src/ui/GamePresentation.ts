import {
  loadingPresenter,
  updateLoading,
} from "./react/features/loading/LoadingOverlay";
import { uiBindings } from "./react/bridge/UIBindings";

export interface GameUIActions {
  explore(): void;
  respawn(): void;
  inventory(): void;
  regenerate(seed: string): void;
  settings(open: boolean): void;
}

/** UI/platform adapter. Engine emits semantic state and commands, never edits view nodes. */
export class GamePresentation {
  get canvas(): HTMLCanvasElement {
    return document.querySelector<HTMLCanvasElement>("#world")!;
  }
  get settingsHost(): HTMLElement {
    return document.getElementById("gui-container")!;
  }
  setActive(active: boolean): void {
    document.body.classList.toggle("flying", active);
    uiBindings.text("explore-label", active ? "Exploring" : "Enter world");
    if (!active)
      document.querySelector<HTMLElement>(".world-card")!.scrollTop = 0;
  }
  initialize(production: boolean): void {
    document.body.classList.add("stage-three", "stage-six");
    if (production) {
      document.body.classList.add("production-game");
      document.getElementById("home")!.hidden = true;
    }
  }
  setBackend(webgpu: boolean): void {
    uiBindings.text("backend", webgpu ? "WebGPU" : "WebGL 2");
  }
  setFlight(flying: boolean): void {
    document.body.classList.toggle("debug-mode", flying);
    uiBindings.text(
      "mode-label",
      flying ? "DEBUG FLIGHT · F3 TO RETURN" : "FIRST PERSON",
    );
    uiBindings.hidden("speed", !flying);
  }
  hideSettings(): void {
    this.showSettings(false);
  }
  get settingsOpen(): boolean {
    return document.body.classList.contains("settings-open");
  }
  showSettings(open: boolean): void {
    document.body.classList.toggle("settings-open", open);
    document
      .getElementById("settings")!
      .setAttribute("aria-expanded", String(open));
    document
      .getElementById("developer-panel")!
      .setAttribute("aria-hidden", String(!open));
  }
  setSeed(seed: string): void {
    document.querySelector<HTMLInputElement>("#seed-input")!.value = seed;
    uiBindings.text("world-seed", seed);
    const url = new URL(location.href);
    url.searchParams.set("seed", seed);
    history.replaceState(null, "", url);
  }
  setLoading(visible: boolean, title = "", detail = ""): void {
    loadingPresenter.show(visible, title, detail);
  }
  setRecoverableError(enabled: boolean): void {
    updateLoading({ recoverable: enabled });
  }
  setLookHint(text: string): void {
    uiBindings.text("look-hint", text);
  }
  setStreamStatus(text: string): void {
    uiBindings.text("stream-status", text);
  }
  bind(actions: GameUIActions, signal: AbortSignal): void {
    const opts = { signal };
    const listen = (id: string, action: () => void) =>
      document.getElementById(id)!.addEventListener("click", action, opts);
    listen("explore", actions.explore);
    if (import.meta.env.DEV) listen("home", actions.respawn);
    listen("open-inventory", actions.inventory);
    const regenerate = () =>
      actions.regenerate(
        document.querySelector<HTMLInputElement>("#seed-input")!.value.trim(),
      );
    listen("regenerate", regenerate);
    document.getElementById("seed-input")!.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Enter") regenerate();
      },
      opts,
    );
    const settings = (open: boolean) => {
      actions.settings(open);
    };
    listen("settings", () =>
      settings(!document.body.classList.contains("settings-open")),
    );
    listen("close-settings", () => settings(false));
    let copyTimer: ReturnType<typeof setTimeout> | undefined;
    listen("copy-seed", () => {
      void navigator.clipboard.writeText(location.href).then(
        () => {
          if (!signal.aborted) uiBindings.text("copy-seed", "Link copied");
        },
        () => {
          if (!signal.aborted)
            uiBindings.text("copy-seed", "Copy the URL above");
        },
      );
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        uiBindings.text("copy-seed", "Copy world link ↗");
      }, 2000);
    });
    signal.addEventListener("abort", () => clearTimeout(copyTimer), {
      once: true,
    });
  }
}
