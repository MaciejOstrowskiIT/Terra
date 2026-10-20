import type { TerraMod } from "../api";

/** Disabled by default. Enable "example-rules" in public/mods/mods.json → plugins. */
export default {
  apiVersion: 1,
  id: "example-rules",
  version: "1.0.0",
  name: "Example exploration rules",
  description: "Warm torches and a small reduction in incoming combat damage.",
  setup(api) {
    api.items.patch("torch", { name: "Explorer Torch", maxStack: 20 });
    api.recipes.patch("torch", { craftTime: 1.5 });
    api.hooks.environment((environment) => ({
      ...environment,
      heat: environment.heat > 0 ? environment.heat + 1 : 0,
    }));
    api.hooks.damage((amount, event) =>
      event.targetId === "player" ? amount * 0.9 : amount,
    );
    api.hooks.worldLoaded(() => {
      const old = api.state.get();
      const visits =
        old &&
        typeof old === "object" &&
        !Array.isArray(old) &&
        typeof old.visits === "number"
          ? old.visits
          : 0;
      api.state.set({ visits: visits + 1 });
    });
  },
} satisfies TerraMod;
