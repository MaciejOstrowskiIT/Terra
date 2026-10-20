import type GUI from "lil-gui";
import { type AdaptiveResolution, saveGraphicsPreferences } from "../../core/AdaptiveResolution";
import type { WorldConfig } from "../../world/types";

export function createRenderingSection(gui: GUI, config: WorldConfig, appearance: () => void, streaming: () => void, quality?: AdaptiveResolution): void {
    const rendering = gui.addFolder("Rendering");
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
}
