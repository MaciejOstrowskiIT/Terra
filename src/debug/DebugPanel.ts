import {
  type AdaptiveResolution,
  saveGraphicsPreferences,
} from "../core/AdaptiveResolution";
import GUI from "lil-gui";
import type { WorldConfig } from "../world/types";
import type { CameraController } from "../core/CameraController";
import { DebugPanelFilter } from "./DebugPanelSearch";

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

    const world = this.gui.addFolder("Generation");
    world.add(this.seedDraft, "seed").name("World seed").listen();
    world
      .add(config, "generatorVersion")
      .name("Saved generator version")
      .listen()
      .disable();
    world
      .add(config, "waterVersion")
      .name("Saved hydrology version")
      .listen()
      .disable();
    world
      .add(
        {
          regenerate: () => {
            config.seed = this.seedDraft.seed;
            regenerate();
          },
        },
        "regenerate",
      )
      .name("Load / create seed");
    world
      .add(config, "heightScale", 50, 420, 5)
      .name("Height multiplier")
      .listen()
      .disable();
    world
      .add(config, "seaLevel", -70, 100, 1)
      .name("Sea level")
      .listen()
      .disable();
    world
      .add(config, "frequency", 0.0003, 0.004, 0.0001)
      .name("Noise frequency")
      .listen()
      .disable();
    const noise = world.addFolder("fBM");
    noise.add(config, "amplitude", 0.3, 2, 0.05).listen().disable();
    noise.add(config, "lacunarity", 1.5, 3, 0.05).listen().disable();
    noise.add(config, "persistence", 0.2, 0.75, 0.01).listen().disable();
    noise.close();
    const rendering = this.gui.addFolder("Rendering");
    rendering
      .add(config, "chunkSize", [64, 128, 256])
      .name("Chunk size")
      .listen()
      .disable();
    rendering
      .add(config, "resolution", [32, 64, 96])
      .name("Terrain segments")
      .listen()
      .disable();
    const streamGraphics = () => {
      saveGraphicsPreferences(config);
      streaming();
    };
    rendering
      .add(config, "renderDistance", 2, 16, 1)
      .name("Render distance")
      .listen()
      .onFinishChange(streamGraphics);
    rendering
      .add(config, "detailDistance", 2, 6, 1)
      .name("Full detail distance")
      .listen()
      .onFinishChange(streamGraphics);
    rendering
      .add(config, "adaptiveQuality")
      .name("Auto render scale")
      .listen()
      .onChange(() => saveGraphicsPreferences(config));
    rendering
      .add(config, "targetFPS", [30, 45, 60])
      .name("Target FPS")
      .listen()
      .onChange(() => saveGraphicsPreferences(config));
    rendering
      .add(config, "renderScale", 0.5, 1, 0.05)
      .name("Max render scale")
      .listen()
      .onFinishChange(() => saveGraphicsPreferences(config));
    if (quality) {
      rendering
        .add(quality.diagnostics, "scale")
        .name("Current scale")
        .listen()
        .disable();
      rendering
        .add(quality.diagnostics, "frameTime")
        .name("Recent frame time")
        .listen()
        .disable();
    }
    rendering
      .add(
        {
          balanced: () => {
            config.renderDistance = 8;
            config.detailDistance = 3;
            config.adaptiveQuality = true;
            config.targetFPS = 60;
            config.renderScale = 1;
            streamGraphics();
          },
        },
        "balanced",
      )
      .name("Balanced long view");
    rendering
      .add(config, "vegetationDensity", 0, 2, 0.1)
      .name("Vegetation density")
      .listen()
      .disable();
    rendering.add(config, "wireframe").name("Wireframe").onChange(appearance);
    rendering.add(config, "fog").name("Atmospheric fog").onChange(appearance);
    const flight = this.gui.addFolder("Camera");
    flight.add(camera, "speed", 5, 800, 1).name("Flight speed").listen();
    flight.add(camera, "acceleration", 1, 20, 0.5).name("Acceleration");
    flight.close();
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
