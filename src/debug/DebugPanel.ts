import type { AdaptiveResolution } from "../core/AdaptiveResolution";
import type { DistantVegetation } from "../world/DistantVegetation";
import GUI from "lil-gui";
import type { WorldConfig } from "../world/types";
import type { CameraController } from "../core/CameraController";
import { DebugPanelFilter } from "./DebugPanelSearch";
import { createGenerationSection } from "./sections/GenerationSection";
import { createRenderingSection } from "./sections/RenderingSection";
import { createCameraSection } from "./sections/CameraSection";
export class DebugPanel {
  readonly gui: GUI;
  readonly searchBox: HTMLElement;
  readonly searchInput: HTMLInputElement;
  readonly searchClearButton: HTMLButtonElement;
  readonly searchCountBadge: HTMLElement;
  readonly searchEmptyNotice: HTMLElement;

  private seedDraft: { seed: string };
  private filter = new DebugPanelFilter();
  private abortController = new AbortController();

  constructor(
    container: HTMLElement,
    config: WorldConfig,
    camera: CameraController,
    regenerate: () => void,
    appearance: () => void,
    streaming: () => void,
    quality?: AdaptiveResolution,
    forest?: DistantVegetation,
  ) {
    this.gui = new GUI({ container, title: "World parameters", width: 320 });
    this.gui.domElement.querySelector(":scope > .title")?.remove();
    this.seedDraft = { seed: config.seed };

    this.searchBox = document.createElement("div");
    this.searchBox.className = "gui-search-box";

    const field = document.createElement("div");
    field.className = "gui-search-field";

    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 20 20");
    icon.setAttribute("class", "gui-search-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML =
      '<circle cx="8.5" cy="8.5" r="5" stroke="currentColor" fill="none" stroke-width="1.6"/><path d="m12.5 12.5 4.5 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>';

    this.searchInput = document.createElement("input");
    this.searchInput.type = "text";
    this.searchInput.className = "gui-search-input";
    this.searchInput.placeholder = "Search parameters...";
    this.searchInput.setAttribute("aria-label", "Search settings");
    this.searchInput.spellcheck = false;
    this.searchInput.autocomplete = "off";

    this.searchClearButton = document.createElement("button");
    this.searchClearButton.type = "button";
    this.searchClearButton.className = "gui-search-clear";
    this.searchClearButton.textContent = "×";
    this.searchClearButton.setAttribute("aria-label", "Clear search");
    this.searchClearButton.title = "Clear search (Esc)";
    this.searchClearButton.hidden = true;

    field.appendChild(icon);
    field.appendChild(this.searchInput);
    field.appendChild(this.searchClearButton);

    const meta = document.createElement("div");
    meta.className = "gui-search-meta";
    this.searchCountBadge = document.createElement("span");
    this.searchCountBadge.className = "gui-search-count";
    this.searchCountBadge.setAttribute("aria-live", "polite");
    meta.appendChild(this.searchCountBadge);

    this.searchBox.appendChild(field);
    this.searchBox.appendChild(meta);

    this.searchEmptyNotice = document.createElement("div");
    this.searchEmptyNotice.className = "gui-search-empty";
    this.searchEmptyNotice.hidden = true;

    container.insertBefore(this.searchBox, this.gui.domElement);
    container.insertBefore(this.searchEmptyNotice, this.gui.domElement);

    const { signal } = this.abortController;

    this.searchInput.addEventListener(
      "input",
      () => {
        this.search(this.searchInput.value);
      },
      { signal },
    );

    this.searchInput.addEventListener(
      "keydown",
      (e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          if (this.searchInput.value) {
            e.preventDefault();
            this.clearSearch();
          } else {
            document.getElementById("close-settings")?.click();
          }
        }
      },
      { signal },
    );

    this.searchInput.addEventListener(
      "keyup",
      (e) => {
        e.stopPropagation();
      },
      { signal },
    );

    this.searchClearButton.addEventListener(
      "click",
      () => {
        this.clearSearch();
        this.searchInput.focus();
      },
      { signal },
    );

    createGenerationSection(this.gui, config, this.seedDraft, regenerate);
    createRenderingSection(
      this.gui,
      config,
      appearance,
      streaming,
      quality,
      forest,
    );
    createCameraSection(this.gui, camera);
  }

  search(query: string): void {
    const raw = query ?? "";
    const trimmed = raw.trim();
    this.searchClearButton.hidden = raw.length === 0;

    const result = this.filter.filter(this.gui as unknown as any, raw);

    if (!result.active) {
      this.searchEmptyNotice.hidden = true;
      if (trimmed.length === 1) {
        this.searchCountBadge.textContent = "Type 2+ characters to search";
      } else {
        this.searchCountBadge.textContent = "";
      }
      return;
    }

    if (result.matchCount === 0) {
      this.searchEmptyNotice.hidden = false;
      this.searchEmptyNotice.textContent = `No settings found matching "${trimmed}"`;
      this.searchCountBadge.textContent = "0 results";
    } else {
      this.searchEmptyNotice.hidden = true;
      this.searchCountBadge.textContent = `${result.matchCount} ${result.matchCount === 1 ? "setting" : "settings"} found`;
    }
  }

  clearSearch(): void {
    this.searchInput.value = "";
    this.search("");
  }

  focusSearch(): void {
    this.searchInput.focus();
    this.searchInput.select();
  }

  blurSearch(): void {
    this.searchInput.blur();
  }

  setSeed(seed: string): void {
    this.seedDraft.seed = seed;
  }

  dispose(): void {
    this.filter.restore(this.gui as unknown as any);
    this.abortController.abort();
    this.searchBox.remove();
    this.searchEmptyNotice.remove();
    this.gui.destroy();
  }
}
