import type GUI from "lil-gui";
import type { WorldConfig } from "../../world/types";

export function createGenerationSection(gui: GUI, config: WorldConfig, seedDraft: {seed: string}, regenerate: () => void): void {
    const world = gui.addFolder("Generation");
    world.add(seedDraft, "seed").name("World seed").listen();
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
            config.seed = seedDraft.seed;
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
}
