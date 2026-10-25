import type GUI from "lil-gui";
import {
  type AdaptiveResolution,
  saveGraphicsPreferences,
} from "../../core/AdaptiveResolution";
import type { WorldConfig } from "../../world/types";
import type { DistantVegetation } from "../../world/DistantVegetation";

export function createRenderingSection(
  gui: GUI,
  config: WorldConfig,
  appearance: () => void,
  streaming: () => void,
  quality?: AdaptiveResolution,
  forest?: DistantVegetation,
): void {
  const rendering = gui.addFolder("Rendering");
  config.grassEnabled ??= true;
  config.grassDensity ??= 1;
  config.grassDistance ??= 56;
  config.grassWind ??= true;
  const grass = rendering.addFolder("Grass");
  grass
    .add(config, "grassEnabled")
    .name("Enable grass")
    .onChange(() => saveGraphicsPreferences(config));
  grass
    .add(config, "grassDensity", 0, 2, 0.1)
    .name("Grass density")
    .onFinishChange(() => saveGraphicsPreferences(config));
  grass
    .add(config, "grassDistance", 16, 96, 8)
    .name("Grass distance (m)")
    .onFinishChange(() => saveGraphicsPreferences(config));
  grass
    .add(config, "grassWind")
    .name("Grass wind")
    .onChange(() => saveGraphicsPreferences(config));
  if (forest) {
    rendering.add(forest, "enabled").name("Distant forests");
    rendering.add(forest, "adaptive").name("Adaptive forest quality");
    rendering
      .add(forest.stats, "quality")
      .name("Forest quality (0–1)")
      .listen()
      .disable();
    rendering
      .add(forest.stats, "clusters")
      .name("Forest clusters (distance)")
      .listen()
      .disable();
  }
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
    .add(config, "renderDistance", 2, 64, 1)
    .name("Landscape distance (chunks)")
    .listen()
    .onFinishChange(streamGraphics);
  config.simulationDistance ??= 160;
  config.objectDetail ??= 1;
  rendering
    .add(config, "simulationDistance", 96, 256, 16)
    .name("Simulation distance (m)")
    .onFinishChange(streamGraphics);
  rendering
    .add(config, "objectDetail", 0.5, 1.5, 0.1)
    .name("Object detail reach")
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
          config.renderDistance = 24;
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
