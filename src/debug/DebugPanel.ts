import type { AdaptiveResolution } from "../core/AdaptiveResolution";
import type { DistantVegetation } from "../world/DistantVegetation";
import GUI from "lil-gui";
import type { WorldConfig } from "../world/types";
import type { CameraController } from "../core/CameraController";
import { mountSettingsWorkspace } from "../ui/react/features/settings/SettingsWorkspace";
import { createGenerationSection } from "./sections/GenerationSection";
import { createRenderingSection } from "./sections/RenderingSection";
import { createCameraSection } from "./sections/CameraSection";
export class DebugPanel {
  readonly gui: GUI;
  private seedDraft: { seed: string };
  private presentation: ReturnType<typeof mountSettingsWorkspace>;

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
    this.gui = new GUI({
      autoPlace: false,
      title: "World parameters",
      width: 320,
    });
    this.seedDraft = { seed: config.seed };
    this.presentation = mountSettingsWorkspace(container, this.gui);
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
    this.presentation.search(query);
  }
  clearSearch(): void {
    this.presentation.search("");
  }
  focusSearch(): void {
    this.presentation.focus();
  }
  blurSearch(): void {
    this.presentation.blur();
  }
  setSeed(seed: string): void {
    this.seedDraft.seed = seed;
  }
  dispose(): void {
    this.presentation.dispose();
    this.gui.destroy();
  }
}
