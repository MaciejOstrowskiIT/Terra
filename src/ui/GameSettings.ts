import { type BuildingType } from "../building/BuildingRegistry";
import { saveGraphicsPreferences } from "../core/AdaptiveResolution";
import { stationRegistry } from "../crafting/StationRegistry";
import { addToDraft } from "../inventory/InventoryService";
import { addModControls } from "../mods/ModBootstrap";
import { RESOURCE_DEFINITIONS } from "../resources/HarvestingRules";
import type { WaterDebugView } from "../water/WaterDebugView";
import type { Species } from "../wildlife/AnimalRegistry";

import type { EngineSettingsContext } from "../core/Engine";
/** Settings registration belongs to UI; services and actions arrive through a typed adapter. */
export async function buildGameSettings(
  context: EngineSettingsContext,
): Promise<void> {
  const [{ DebugPanel }, { TestToolsSettings, localTestTools }] =
    await Promise.all([
      import("../debug/DebugPanel"),
      import("../debug/TestToolsSettings"),
    ]);
  if (context.disposed) return;
  context.panel = new DebugPanel(
    context.view.settingsHost,
    context.config,
    context.controls,
    () => context.regenerate(),
    () => context.world.applyAppearance(),
    () => context.world.applyAppearance(),
    context.quality,
    context.world.distant.vegetation,
  );
  context.weather.controls(context.panel.gui);
  context.testTools = new TestToolsSettings(
    context.mutations,
    localTestTools(context.mutations),
    () => {
      if (context.inventoryUI.isOpen && !context.inventoryUI.hide())
        return false;
      if (context.containerUI.isOpen && !context.containerUI.hide())
        return false;
      context.skillsUI.hide();
      context.uiController.closePanel();
      context.fireUI.hide();
      context.builder.exit();
      if (context.flying) context.toggleFly();
      context.view.hideSettings();
      context.input.release();
      context.input.suspended = true;
      context.input.externalOverlay = true;
      context.player.stopMovement();
      context.controls.stop();
      return true;
    },
    () => {
      context.input.externalOverlay = false;
      context.input.resumeAfterOverlay();
    },
  );
  const testing = context.panel.gui.addFolder("Testing & sandbox");
  testing
    .add({ open: () => context.testTools.show() }, "open")
    .name("Items & free building…");
  testing.close();
  context.underground.controls(
    context.panel.gui,
    context.camera,
    context.physicsDebug,
  );
  addModControls(context.panel.gui);
  const performanceTools = context.panel.gui.addFolder("Performance profiler");
  performanceTools
    .add({ hud: () => context.profiling.toggleHUD() }, "hud")
    .name("Toggle HUD (F9)");
  performanceTools
    .add({ tools: () => context.profiling.togglePanel() }, "tools")
    .name("Open DevTools (F10)");
  performanceTools.close();
  const inputSettings = context.panel.gui.addFolder("Controls");
  inputSettings
    .add(context.input, "useKey", { F: "KeyF", G: "KeyG", Q: "KeyQ" })
    .name("Use food / drink")
    .onChange((key: string) => {
      try {
        localStorage.setItem("terra-use-key", key);
      } catch {}
    });
  inputSettings
    .add(context.input, "lookMode", {
      "Normal (PC)": "normal",
      "Rotate 90° (Android Pad)": "swap-90",
      "Rotate 270° (Android Pad)": "swap-270",
      "Swap X / Y": "swap",
    })
    .name("Touchpad / Look axes")
    .onChange((val: string) => {
      try {
        localStorage.setItem("terra-look-mode", val);
      } catch {}
    });
  inputSettings
    .add(context.input, "invertX")
    .name("Invert X")
    .onChange((val: boolean) => {
      try {
        localStorage.setItem("terra-invert-x", String(val));
      } catch {}
    });
  inputSettings
    .add(context.input, "invertY")
    .name("Invert Y")
    .onChange((val: boolean) => {
      try {
        localStorage.setItem("terra-invert-y", String(val));
      } catch {}
    });
  inputSettings.close();
  const combatSettings = context.panel.gui.addFolder("Combat");
  combatSettings
    .add(context.mutations.combatSettings, "cameraShake")
    .name("Camera shake")
    .listen()
    .onChange(() => context.mutations.survival.onChange());
  combatSettings
    .add(context.mutations.combatSettings, "floatingNumbers")
    .name("Damage numbers")
    .listen()
    .onChange(() => context.mutations.survival.onChange());
  combatSettings.close();
  if (import.meta.env.DEV) {
    const { WaterDebugView } = await import("../water/WaterDebugView");
    if (context.disposed) return;
    context.waterDebug = new WaterDebugView(context.scene);
    const waterWorkshop = context.panel.gui.addFolder(
      "Water & fishing workshop",
    );
    for (const option of Object.keys(
      context.waterDebug.options,
    ) as (keyof WaterDebugView["options"])[])
      waterWorkshop
        .add(context.waterDebug.options, option)
        .name("Show " + option);
    for (const key of Object.keys(
      context.waterDebug.diagnostics,
    ) as (keyof WaterDebugView["diagnostics"])[])
      waterWorkshop.add(context.waterDebug.diagnostics, key).listen().disable();
    waterWorkshop
      .add(
        {
          supplies: () => {
            const result = context.mutations.inventory.atomic(
              (d) =>
                addToDraft(
                  d,
                  "fishing-rod",
                  1,
                  [30, 31, 32, 33, 34, 35],
                  context.mutations.inventory.isLocked,
                ) === 0 &&
                ["fishing-line", "fishing-bait"].every(
                  (id) =>
                    addToDraft(
                      d,
                      id,
                      20,
                      undefined,
                      context.mutations.inventory.isLocked,
                    ) === 0,
                ),
            );
            context.survivalHUD.message(
              result.ok
                ? "Fishing rod in hotbar; line and bait in pack."
                : "Free a hotbar slot and pack space.",
            );
          },
        },
        "supplies",
      )
      .name("Grant fishing supplies");
    waterWorkshop
      .add({ inspect: () => context.inspectWater() }, "inspect")
      .name("Inspect nearest water");
    waterWorkshop
      .add({ inspect: () => context.inspectSpring() }, "inspect")
      .name("Inspect nearest spring");
    const waterLocation = {
      x: 0,
      z: 0,
      inspect: () => {
        const { x, z } = waterLocation;
        if (!Number.isFinite(x) || !Number.isFinite(z)) return;
        const y = context.world.generator.height(x, z);
        context.beginSpawn(false, [x, y + 0.1, z]);
      },
    };
    waterWorkshop.add(waterLocation, "x").name("Inspect world X");
    waterWorkshop.add(waterLocation, "z").name("Inspect world Z");
    waterWorkshop.add(waterLocation, "inspect").name("Inspect coordinates");
    waterWorkshop.close();
    const { WorldExplorationView } =
      await import("../debug/WorldExplorationView");
    if (context.disposed) return;
    context.exploration = new WorldExplorationView(
      context.world,
      context.camera,
      context.panel.gui,
    );
    const craftingWorkshop = context.panel.gui.addFolder("Crafting workshop");
    craftingWorkshop
      .add(
        {
          supplies: () => {
            const items = [
              "workbench",
              "furnace",
              "forge",
              "charcoal-kiln",
              "repair-station",
            ];
            const result = context.mutations.inventory.atomic(
              (d) =>
                items.every(
                  (id) =>
                    addToDraft(
                      d,
                      id,
                      1,
                      undefined,
                      context.mutations.inventory.isLocked,
                    ) === 0,
                ) &&
                Object.entries({
                  wood: 100,
                  stone: 100,
                  fiber: 80,
                  "copper-ore": 12,
                  "tin-ore": 8,
                  "iron-ore": 8,
                  charcoal: 6,
                }).every(
                  ([id, q]) =>
                    addToDraft(
                      d,
                      id,
                      q,
                      undefined,
                      context.mutations.inventory.isLocked,
                    ) === 0,
                ),
            );
            context.survivalHUD.message(
              result.ok
                ? "Station supplies added. Craft/upgrade stations through E."
                : "Free space for station supplies.",
            );
          },
        },
        "supplies",
      )
      .name("Grant station supplies");
    for (const station of stationRegistry.all())
      craftingWorkshop
        .add(
          {
            inspect: () =>
              context.inspectPlacedBuilding(station.id as BuildingType),
          },
          "inspect",
        )
        .name("Inspect nearest " + station.name);
    craftingWorkshop.close();
    const combatWorkshop = context.panel.gui.addFolder("Combat workshop");
    combatWorkshop
      .add(context.combat.hitboxes, "debug")
      .name("Show attack sweeps");
    combatWorkshop
      .add(
        {
          grant: () => {
            const result = context.mutations.inventory.atomic((d) =>
              [
                "stone-spear",
                "wooden-bow",
                "iron-sword",
                "leather-hood",
                "leather-chestpiece",
                "leather-pants",
                "wooden-arrow",
                "stone-arrow",
              ].every(
                (id) =>
                  addToDraft(
                    d,
                    id,
                    id.endsWith("-arrow") ? 30 : 1,
                    undefined,
                    context.mutations.inventory.isLocked,
                  ) === 0,
              ),
            );
            context.survivalHUD.message(
              result.ok
                ? "Combat equipment added to your pack."
                : "Make room in your pack first.",
            );
          },
        },
        "grant",
      )
      .name("Grant combat equipment");
    for (const key of [
      "dodgeCost",
      "dodgeSpeed",
      "blockMultiplier",
      "blockStamina",
    ] as const)
      combatWorkshop.add(
        context.combat.defense,
        key,
        0,
        key === "dodgeSpeed" ? 20 : key === "dodgeCost" ? 50 : 1,
        0.05,
      );
    combatWorkshop.close();
    const playerFolder = context.panel.gui.addFolder("Player & physics");
    playerFolder
      .add({ respawn: () => context.respawn() }, "respawn")
      .name("Respawn safely");
    playerFolder
      .add({ toggle: () => context.toggleFly() }, "toggle")
      .name("Toggle debug flight (F3)");
    playerFolder
      .add(context.look, "sensitivity", 0.0003, 0.005, 0.0001)
      .name("Mouse sensitivity");
    playerFolder
      .add(context.look, "smoothing", 8, 60, 1)
      .name("Mouse smoothing");
    playerFolder
      .add(context.physicsDebug, "enabled")
      .name("Show physics colliders");
    const movement = playerFolder.addFolder("Movement tuning");
    movement.add(context.player.config, "walkSpeed", 1, 10, 0.1);
    movement.add(context.player.config, "sprintSpeed", 2, 15, 0.1);
    movement.add(context.player.config, "crouchSpeed", 1, 5, 0.1);
    movement.add(context.player.config, "jumpVelocity", 2, 9, 0.1);
    movement.add(context.player.config, "gravity", -25, -3, 0.1);
    movement.close();
    const stats = playerFolder.addFolder("Stamina tuning");
    stats.add(context.player.stats.config, "sprintDrain", 1, 40, 1);
    stats.add(context.player.stats.config, "jumpCost", 0, 40, 1);
    stats.add(context.player.stats.config, "regeneration", 1, 50, 1);
    stats.add(context.player.stats.config, "regenerationDelay", 0, 3, 0.1);
    stats.close();
    playerFolder.close();
    const gathering = context.panel.gui.addFolder("Resources & save");
    gathering
      .add({ grant: () => context.mutations.grantDeveloperLoadout() }, "grant")
      .name("Grant developer tools");
    gathering
      .add(
        {
          supplies: () =>
            context.mutations.inventory.atomic((d) =>
              ["wood", "stone", "fiber"].every(
                (id) =>
                  addToDraft(
                    d,
                    id,
                    100,
                    undefined,
                    context.mutations.inventory.isLocked,
                  ) === 0,
              ),
            ),
        },
        "supplies",
      )
      .name("Grant test supplies");
    gathering
      .add({ tree: () => context.approachResource("tree") }, "tree")
      .name("Inspect nearest tree");
    gathering
      .add({ rock: () => context.approachResource("rock") }, "rock")
      .name("Inspect nearest boulder");
    gathering
      .add({ bush: () => context.approachResource("bush") }, "bush")
      .name("Inspect nearest fiber bush");
    gathering
      .add(
        {
          save: () => {
            void context.mutations.flush().catch(() => {});
          },
        },
        "save",
      )
      .name("Save progress now");
    gathering
      .add(
        {
          reset: () => {
            if (
              window.confirm(
                `Reset all local progress for seed “${context.mutations.seed}”? Inventory, crafting jobs, buildings, storage contents and resource changes will be removed. This cannot be undone.`,
              )
            )
              void context.resetSavedWorld();
          },
        },
        "reset",
      )
      .name("Reset saved world progress");
    const durability = gathering.addFolder("Untouched resource tuning");
    durability
      .add(RESOURCE_DEFINITIONS.tree, "maxHealth", 20, 360, 10)
      .name("Tree health");
    durability
      .add(RESOURCE_DEFINITIONS.rock, "maxHealth", 20, 360, 10)
      .name("Rock durability");
    durability
      .add(RESOURCE_DEFINITIONS.tree, "yield", 1, 100, 1)
      .name("Wood per tree");
    durability
      .add(RESOURCE_DEFINITIONS.rock, "yield", 1, 100, 1)
      .name("Stone per boulder");
    durability
      .add(RESOURCE_DEFINITIONS.bush, "yield", 1, 100, 1)
      .name("Fiber per bush");
    durability.close();
    gathering.close();
    const construction = context.panel.gui.addFolder("Building workshop");
    construction
      .add(context.builder, "showSnapPoints")
      .name("Show snap points");
    construction
      .add({ demo: () => context.createVerticalDemo() }, "demo")
      .name("Build vertical access demo");
    construction
      .add(
        {
          supplies: () => {
            const result = context.mutations.inventory.atomic(
              (d) =>
                addToDraft(
                  d,
                  "wood",
                  1000,
                  undefined,
                  context.mutations.inventory.isLocked,
                ) === 0 &&
                addToDraft(
                  d,
                  "wooden-storage-box",
                  2,
                  undefined,
                  context.mutations.inventory.isLocked,
                ) === 0 &&
                addToDraft(
                  d,
                  "campfire",
                  2,
                  undefined,
                  context.mutations.inventory.isLocked,
                ) === 0,
            );
            context.survivalHUD.message(
              result.ok
                ? "Building supplies added to this seed."
                : "Make room in your pack first.",
            );
          },
        },
        "supplies",
      )
      .name("Grant building supplies");
    construction
      .add({ site: () => context.inspectBuildingSite() }, "site")
      .name("Inspect clear building site");
    construction
      .add({ shelter: () => context.completeTestShelter() }, "shelter")
      .name("Complete nearest test shelter");
    for (const [type, label] of [
      ["door", "door"],
      ["storage-box", "storage box"],
      ["campfire", "campfire"],
      ["ladder", "ladder"],
      ["hatch", "hatch"],
    ] as const)
      construction
        .add({ inspect: () => context.inspectPlacedBuilding(type) }, "inspect")
        .name(`Inspect nearest ${label}`);
    construction.close();
    const { AnimalDebugView } = await import("../wildlife/AnimalDebugView");
    if (context.disposed) return;
    context.animalDebug = new AnimalDebugView(context.scene);
    const wildlife = context.panel.gui.addFolder("Wildlife & navigation"),
      spawnChoice = { species: "deer" as Species };
    wildlife
      .add(spawnChoice, "species", ["deer", "boar", "wolf", "rabbit"])
      .name("Animal species");
    wildlife
      .add(
        {
          spawn: () =>
            context.survivalHUD.message(
              context.animals.spawn(spawnChoice.species)
                ? "Animal spawned safely ahead."
                : "No safe spawn space, or population limit reached.",
            ),
        },
        "spawn",
      )
      .name("Spawn selected animal");
    wildlife
      .add({ remove: () => context.animals.removeNearby() }, "remove")
      .name("Remove nearby animals");
    wildlife.add(context.animals, "aiEnabled").name("Animal AI enabled");
    wildlife
      .add(context.animals.config, "density", 0.25, 3, 0.25)
      .name("Spawn density");
    wildlife
      .add(context.animals.config, "maxActive", 5, 50, 1)
      .name("Active animal limit");
    wildlife
      .add(context.config, "simulationDistance", 96, 256, 16)
      .name("Simulation radius")
      .listen()
      .onFinishChange(() => saveGraphicsPreferences(context.config));
    for (const key of [
      "perception",
      "ranges",
      "states",
      "targets",
      "paths",
      "collisions",
    ] as const)
      wildlife.add(context.animalDebug.options, key).name(`Show ${key}`);
    const counts = { active: 0, aiMilliseconds: 0 };
    wildlife.add(counts, "active").name("Active animals").listen().disable();
    wildlife
      .add(counts, "aiMilliseconds")
      .name("AI + navigation ms / tick")
      .listen()
      .disable();
    wildlife.onOpenClose(() => {
      counts.active = context.animals.active.size;
      counts.aiMilliseconds = Number(context.animals.averageAI.toFixed(2));
    });
    context.animalMetrics = counts;
    wildlife.close();
    const survival = context.mutations.survival,
      needs = context.panel.gui.addFolder("Survival workshop");
    for (const key of ["health", "hunger", "thirst", "wetness"] as const)
      needs
        .add(survival.stats, key, 0, 100, 1)
        .listen()
        .onFinishChange(() => survival.onChange());
    needs
      .add(survival.stats, "bodyTemperature", 28, 41, 0.1)
      .listen()
      .onFinishChange(() => survival.onChange());
    needs.add(survival, "needsEnabled").name("Needs drain enabled");
    needs.add(survival, "timeSpeed", 0.1, 100, 1).name("World time speed");
    const clock = { hour: 9 };
    needs
      .add(clock, "hour", 0, 23.99, 0.1)
      .name("Set hour")
      .onChange((hour: number) => {
        const day = Math.floor(survival.state.elapsed / 86400);
        survival.state.elapsed = day * 86400 + ((hour - 9 + 24) % 24) * 3600;
        survival.onChange();
      });
    needs
      .add(survival.config, "dayDuration", 120, 7200, 60)
      .name("Real seconds per day");
    needs
      .add(survival.config, "hungerDuration", 60, 3600, 60)
      .name("Hunger duration");
    needs
      .add(survival.config, "thirstDuration", 60, 3600, 60)
      .name("Thirst duration");
    needs
      .add(
        {
          kill: () => survival.die(context.feetPosition(), "A deliberate end"),
        },
        "kill",
      )
      .name("Kill player");
    needs
      .add({ respawn: () => context.respawn() }, "respawn")
      .name("Respawn player");
    needs
      .add(
        {
          grant: () =>
            context.mutations.inventory.atomic((d) =>
              [
                "berries",
                "mushrooms",
                "cooked-mushrooms",
                "clean-water",
                "dirty-water",
                "sleeping-bag",
              ].every(
                (id) =>
                  addToDraft(
                    d,
                    id,
                    id.includes("water") || id === "sleeping-bag" ? 1 : 10,
                    undefined,
                    context.mutations.inventory.isLocked,
                  ) === 0,
              ),
            ),
        },
        "grant",
      )
      .name("Grant survival supplies");
    needs
      .add(
        {
          spawn: () =>
            context.food.spawn(
              context.world.generator,
              context.player.position,
            ),
        },
        "spawn",
      )
      .name("Spawn food plants nearby");
    needs
      .add(
        {
          poison: () => {
            survival.effects.refresh("food-poisoning", 60);
            survival.onChange();
          },
        },
        "poison",
      )
      .name("Apply food poisoning");
    needs
      .add(
        {
          clear: () => {
            survival.effects.clear();
            survival.onChange();
          },
        },
        "clear",
      )
      .name("Clear status effects");
    needs.close();
  }
  const progress = context.panel.gui.addFolder("Local progress");
  progress
    .add(
      {
        save: () => {
          context.mutations.survival.onChange();
          void context.mutations
            .flush()
            .then(() => context.survivalHUD.message("Progress saved."))
            .catch(() =>
              context.survivalHUD.message(
                "Local save failed. Free browser storage and retry.",
              ),
            );
        },
      },
      "save",
    )
    .name("Save progress now");
  progress.close();
}
