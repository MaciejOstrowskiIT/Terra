import { GamePresentation } from "../ui/GamePresentation";
import { StationEffects } from "../crafting/StationEffects";
import { ProgressionUI } from "../progression/ProgressionUI";
import type { TestToolsSettings } from "../debug/TestToolsSettings";
import { WaterVolumeSystem } from "../water/WaterVolumeSystem";
import { WaterPresentation } from "../water/WaterPresentation";
import { FishingWorld } from "../fishing/FishingWorld";
import type { WaterDebugView } from "../water/WaterDebugView";
import { ContinentalGenerator } from "../world/ContinentalGenerator";
import { RiverHydrology } from "../world/RiverHydrology";
import {
  UndergroundWorldManager,
  applyUndergroundConfig,
} from "../underground/UndergroundWorldManager";
import { addModControls } from "../mods/ModBootstrap";
import { EngineProfiler } from "../profiling/EngineProfiler";
import { RenderPreparation } from "./RenderPreparation";
import { WorldLoadingScreen } from "../ui/WorldLoadingScreen";
import { profiler } from "../profiling/PerformanceProfiler";
import { WeatherManager } from "../weather/WeatherManager";
import type { WorldExplorationView } from "../debug/WorldExplorationView";
import { applyGenerationMetadata } from "../world/GenerationMetadata";
import { CombatSystem } from "../combat/CombatSystem";
import {
  AdaptiveResolution,
  restoreGraphicsPreferences,
  saveGraphicsPreferences,
} from "./AdaptiveResolution";
import { AnimalWorld } from "../wildlife/AnimalWorld";
import type { AnimalDebugView } from "../wildlife/AnimalDebugView";
import type { Species } from "../wildlife/AnimalRegistry";
import { SurvivalUI } from "../survival/SurvivalUI";
import { CampfireUI } from "../survival/CampfireUI";
import { EnvironmentSampler } from "../survival/Environment";
import { FoodWorld } from "../survival/FoodWorld";
import * as THREE from "three/webgpu";
import { createRenderer } from "./Renderer";
import { CameraController } from "./CameraController";
import { InputManager } from "./InputManager";
import { World } from "../world/World";
import { defaultConfig } from "../world/types";
import type { DebugPanel } from "../debug/DebugPanel";
import { StatsHUD } from "../debug/StatsHUD";
import { FrameMetrics } from "../debug/FrameMetrics";
import { PhysicsWorld } from "../physics/PhysicsWorld";
import { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
import { PhysicsDebugView } from "../physics/PhysicsDebugView";
import {
  PlayerController,
  type MovementInput,
} from "../player/PlayerController";
import { FirstPersonCameraController } from "../player/FirstPersonCameraController";
import { PlayerSpawnManager } from "../player/PlayerSpawnManager";
import {
  InteractionSystem,
  SpawnBeacon,
} from "../interaction/InteractionSystem";
import { SurvivalHUD } from "../debug/SurvivalHUD";
import {
  IndexedDBMutationRepository,
  WorldMutationStore,
} from "../persistence/WorldMutationStore";
import { ResourceTargeting } from "../resources/ResourceTargeting";
import { HarvestEffects } from "../resources/HarvestEffects";
import { GatheringSystem } from "../resources/GatheringSystem";
import { GatheringHUD } from "../debug/GatheringHUD";
import { RESOURCE_DEFINITIONS } from "../resources/HarvestingRules";
import type { ResourceKind } from "../resources/ResourceIdentity";
import RAPIER from "@dimforge/rapier3d-compat";
import { PLAYER_QUERY } from "../physics/PhysicsWorld";
import { InventoryUI } from "../ui/InventoryUI";
import { HeldItemRenderer } from "../equipment/HeldItemRenderer";
import { addToDraft } from "../inventory/InventoryService";
import { BuildingWorld } from "../building/BuildingWorld";
import { BuildingController } from "../building/BuildingController";
import { ContainerUI } from "../ui/ContainerUI";
import {
  buildingRegistry,
  type BuildingType,
  type Vec3,
} from "../building/BuildingRegistry";
import { stationRegistry } from "../crafting/StationRegistry";
import { snapPlacement, worldPoint } from "../building/BuildingSnapping";
import { terrainPlacementCheck, rotation } from "../building/BuildingPhysics";
import type { BuildingPlacement } from "../building/BuildingTypes";
import { GameUIController } from "../ui/react/bridge/GameUIController.ts";

export class Engine {
  private readonly view = new GamePresentation();
  private readonly uiController = new GameUIController();
  private water!: WaterVolumeSystem;
  private waterPresentation!: WaterPresentation;
  private fishing!: FishingWorld;
  private waterDebug?: WaterDebugView;
  private profiling!: EngineProfiler;
  private renderPreparation!: RenderPreparation;
  private startup = new WorldLoadingScreen();
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(
    62,
    innerWidth / innerHeight,
    0.06,
    24000,
  );
  private renderer!: THREE.WebGPURenderer;
  private quality!: AdaptiveResolution;
  private input!: InputManager;
  private controls!: CameraController;
  private look!: FirstPersonCameraController;
  private world!: World;
  private physics!: PhysicsWorld;
  private terrainPhysics!: TerrainPhysicsManager;
  private physicsDebug!: PhysicsDebugView;
  private player!: PlayerController;
  private spawn!: PlayerSpawnManager;
  private interaction!: InteractionSystem;
  private beacon: SpawnBeacon | null = null;
  private mutations!: WorldMutationStore;
  private gathering!: GatheringSystem;
  private gatheringHUD!: GatheringHUD;
  private effects!: HarvestEffects;
  private inventoryUI!: InventoryUI;
  private skillsUI!: ProgressionUI;
  private testTools!: TestToolsSettings;
  private heldItems!: HeldItemRenderer;
  private buildings!: BuildingWorld;
  private builder!: BuildingController;
  private stationEffects!: StationEffects;
  private containerUI!: ContainerUI;
  private needsUI!: SurvivalUI;
  private fireUI!: CampfireUI;
  private environment!: EnvironmentSampler;
  private food!: FoodWorld;
  private animals!: AnimalWorld;
  private combat!: CombatSystem;
  private underground!: UndergroundWorldManager;
  private weather!: WeatherManager;
  private exploration?: WorldExplorationView;
  private animalDebug?: AnimalDebugView;
  private animalMetrics?: { active: number; aiMilliseconds: number };
  private spawnLookAt: Vec3 | null = null;
  private resumeOnSpawn = false;
  private lastGrounded: Vec3 | null = null;
  private loadingSave = false;
  private worldRevision = 0;
  private panel!: DebugPanel;
  private hud = new StatsHUD();
  private survivalHUD = new SurvivalHUD();
  private metrics = new FrameMetrics();
  private previousTime = 0;
  private aborted = new AbortController();
  private flying = false;
  private savedRotation = new THREE.Quaternion();
  private idleInput: MovementInput = {
    x: 0,
    z: 0,
    jump: false,
    crouch: false,
    sprint: false,
  };
  private interactionElapsed = 0;
  private failed = false;
  private disposed = false;
  private config = {
    ...defaultConfig,
    seed:
      new URLSearchParams(location.search).get("seed") || defaultConfig.seed,
  };
  async start(): Promise<void> {
    restoreGraphicsPreferences(this.config);
    this.renderer = await createRenderer(this.view.canvas);
    this.quality = new AdaptiveResolution(this.renderer, this.config);
    this.setLoading(
      true,
      "Preparing your first steps",
      "Initializing physics and finding a safe place to land.",
    );
    this.mutations = new WorldMutationStore(
      await IndexedDBMutationRepository.open(),
    );
    await this.mutations.loadSeed(this.config.seed, this.config);
    applyGenerationMetadata(this.config, this.mutations.generation);
    applyUndergroundConfig(this.config, this.mutations);
    this.world = new World(this.scene, this.config);
    this.world.chunks.filterSpring = (spring) =>
      !this.underground?.excludeWildlife(spring.x, spring.z) &&
      !this.mutations.buildings
        .nearby(spring.x, spring.z, spring.width + 6)
        .some(
          (piece) =>
            piece.type !== "loot-bag" &&
            Math.abs(piece.position[1] - spring.y) < 8,
        );
    this.world.chunks.filterDetail = (detail, cx, cz) => {
      const x = cx * this.config.chunkSize + detail.x,
        z = cz * this.config.chunkSize + detail.z;
      if (this.underground?.excludeDetail(x, z, detail)) return false;
      if (this.world.generator.version === 1) return true;
      return !this.mutations.buildings.nearby(x, z, 7).some((piece) => {
        if (
          detail.y > piece.position[1] + 4 ||
          detail.y < piece.position[1] - 3
        )
          return false;
        const definition = buildingRegistry.get(piece.type);
        if (!definition || piece.type === "loot-bag") return false;
        const dx = x - piece.position[0],
          dz = z - piece.position[2],
          c = Math.cos(piece.yaw),
          s = Math.sin(piece.yaw),
          lx = dx * c - dz * s,
          lz = dx * s + dz * c;
        const radiusX =
            Math.max(...definition.footprint.map((v) => Math.abs(v[0]))) + 0.6,
          radiusZ =
            Math.max(...definition.footprint.map((v) => Math.abs(v[1]))) + 0.6;
        return Math.abs(lx) < radiusX && Math.abs(lz) < radiusZ;
      });
    };
    this.world.chunks.isFoodRemoved = (id) =>
      this.mutations.survival.foodRemoved(id);
    this.world.chunks.isResourceRemoved = (id) => this.mutations.isRemoved(id);
    this.physics = await PhysicsWorld.create();
    this.terrainPhysics = new TerrainPhysicsManager(
      this.physics,
      this.config,
      (id) => this.mutations.isRemoved(id),
      { activationBudgetMs: 1, streamingBudget: this.world.streaming },
    );
    this.world.chunks.onAdded = (key, data, x, z) =>
      this.terrainPhysics.add(key, data, x, z);
    this.world.chunks.onRemoved = (key) => {
      this.terrainPhysics.remove(key);
      this.gathering?.effects.dropChunk(key);
      const target = this.gathering?.targeting.target;
      if (
        target &&
        `${target.resource.chunkX},${target.resource.chunkZ}` === key
      )
        this.gathering.targeting.clear();
    };
    this.input = new InputManager(this.renderer.domElement);
    this.input.canEnter = () =>
      this.startup.ready && !this.failed && !this.loadingSave;
    this.controls = new CameraController(this.camera, this.input);
    this.look = new FirstPersonCameraController(this.camera, this.input);
    this.player = new PlayerController(
      this.physics,
      {
        hasSupport: (x, z, r) =>
          this.terrainPhysics.hasSupport(x, z, r) &&
          (!this.underground ||
            this.underground.supports(x, this.player.position.y, z)),
      },
      undefined,
      this.mutations.survival.stats,
    );
    this.spawn = new PlayerSpawnManager(
      this.physics,
      this.terrainPhysics,
      this.player,
    );
    this.physicsDebug = new PhysicsDebugView(this.scene, this.physics);
    this.interaction = new InteractionSystem(this.physics, this.camera);
    this.buildings = new BuildingWorld(
      this.mutations.buildings,
      this.physics,
      this.scene,
      this.interaction,
    );
    this.buildings.toggleGuard = (p, progress) =>
      !buildingRegistry.get(p.type)?.hinge ||
      this.buildings.physics.validateDoorToggle(
        p,
        this.player.collider,
        progress,
      ).ok;
    this.player.ladder.isValid = (id) =>
      this.mutations.buildings.isSupported(id) &&
      this.buildings.physics.active.has(id);
    this.player.ladder.nearby = () =>
      this.buildings.physics.nearbyLadders(
        this.player.position.x,
        this.player.position.z,
      );
    this.player.ladder.isTargetCollider = (id, handle) =>
      this.buildings.physics.colliderOwners.get(handle) === id;
    this.builder = new BuildingController(
      this.mutations.buildings,
      this.buildings,
      this.camera,
      this.input,
      this.player,
      this.terrainPhysics,
      (x, z) =>
        this.underground?.isBelowSurface(x, this.player.position.y, z)
          ? (this.underground.exposure(x, this.player.position.y - 1, z)
              ?.water ?? -Infinity)
          : this.world.generator.waterLevel(x, z),
    );
    this.builder.onMessage = (message) => this.survivalHUD.message(message);
    this.containerUI = new ContainerUI(this.mutations, () =>
      this.closeContainer(),
    );
    this.environment = new EnvironmentSampler(this.mutations.buildings);
    this.food = new FoodWorld(
      this.mutations.survival,
      this.world.chunks,
      this.physics,
      this.interaction,
      this.scene,
    );
    this.fireUI = new CampfireUI(this.mutations, () => this.closeFire());
    this.mutations.survival.onMessage = (message) =>
      this.survivalHUD.message(message);
    this.mutations.survival.onDeath = () => this.onDeath();
    this.buildings.physics.onInteract = (id) => {
      if (
        this.mutations.survival.dead ||
        !this.mutations.ready ||
        this.mutations.lastError
      )
        return;
      const piece = this.mutations.buildings.get(id);
      if (!piece) return;
      if (piece.arrowPickup) {
        const result = this.mutations.buildings.quickTransfer(
          id,
          "container",
          0,
        );
        this.survivalHUD.message(
          result.ok
            ? "Arrow collected."
            : (result.error ?? "No room for the arrow."),
        );
        return;
      }
      if (
        piece.type === "storage-box" ||
        piece.type === "loot-bag" ||
        this.mutations.stations.definition(id)
      ) {
        this.builder.exit();
        this.input.release();
        this.input.suspended = true;
        this.player.stopMovement();
        this.containerUI.show(id);
      } else if (buildingRegistry.get(piece.type)?.climb) {
        const definition = buildingRegistry.get(piece.type)!.climb!;
        const attached = this.player.ladder.begin({
          id: piece.id,
          origin: piece.position,
          yaw: piece.yaw,
          definition,
        });
        this.survivalHUD.message(
          attached
            ? "Ladder · Look up / down + W · Space release"
            : "Move closer to the ladder and stand up before climbing.",
        );
      } else if (piece.type === "sleeping-bag")
        this.mutations.survival.bindBed(id);
      else if (piece.type === "campfire") {
        this.builder.exit();
        this.input.release();
        this.input.suspended = true;
        this.player.stopMovement();
        this.fireUI.show(id);
      } else {
        const result = this.mutations.buildings.toggle(id, () =>
          piece.type === "door" || buildingRegistry.get(piece.type)?.hinge
            ? this.buildings.physics.validateDoorToggle(
                piece,
                this.player.collider,
              )
            : { ok: true },
        );
        if (!result.ok)
          this.survivalHUD.message(result.error ?? "Cannot interact.");
      }
    };
    this.effects = new HarvestEffects(
      this.scene,
      this.world.chunks.detailResources,
    );
    this.gathering = new GatheringSystem(
      this.mutations,
      new ResourceTargeting(
        this.camera,
        this.physics,
        this.terrainPhysics,
        this.world.chunks.chunks,
        () => this.config.chunkSize,
      ),
      this.terrainPhysics,
      this.effects,
      (target) => this.camera.getWorldDirection(target),
    );
    this.gatheringHUD = new GatheringHUD(this.mutations, (index) => {
      this.mutations.selectSlot(index);
      if (this.input.active) this.input.focusGame();
    });
    this.inventoryUI = new InventoryUI(this.mutations, () =>
      this.toggleInventory(),
    );
    this.inventoryUI.onUse = (slot) => {
      this.useItem(slot);
    };
    this.needsUI = new SurvivalUI(this.mutations, () => this.respawn());
    this.heldItems = new HeldItemRenderer(
      this.gathering.equipment,
      this.camera,
      this.scene,
    );
    this.animals = new AnimalWorld(
      this.mutations,
      this.physics,
      () => this.world.generator,
      this.terrainPhysics,
      this.player,
      this.camera,
      this.scene,
      this.interaction,
    );
    this.underground = new UndergroundWorldManager(
      this.world,
      this.physics,
      this.terrainPhysics,
      this.mutations,
      this.animals.audio,
    );
    this.buildings.renderer.externalFireLighting = true;
    this.underground.onTeleport = (p, target) => {
      this.spawnLookAt = target;
      this.beginSpawn(false, p);
    };
    this.underground.onMessage = (text) => this.survivalHUD.message(text);
    this.spawn.undergroundStatus = (x, y, z) =>
      this.underground.statusAt(x, y, z);
    this.builder.additionalValidation = (p) => this.underground.canBuild(p);
    this.gathering.targeting.extras = () => this.underground.regions.values();
    this.animals.navigation.excluded = (x, z) =>
      this.underground.excludeWildlife(x, z);
    this.stationEffects = new StationEffects(
      this.mutations,
      this.scene,
      this.animals.audio,
      this.buildings,
    );
    this.weather = new WeatherManager(
      this.mutations,
      this.world,
      this.camera,
      this.physics,
      this.animals,
      this.renderer,
    );
    this.water = new WaterVolumeSystem(() => this.world.generator);
    this.player.swimming.water = this.water;
    this.environment.water = this.water;
    this.spawn.water = (x, y, z) => this.water.query(x, y, z);
    this.water.underground = (x, y, z) => {
      const e = this.underground.exposure(x, y, z);
      return e
        ? { water: e.water, floor: this.underground.waterFloor(x, y, z) }
        : null;
    };
    this.waterPresentation = new WaterPresentation(this.world.fog);
    this.fishing = new FishingWorld(
      this.mutations,
      this.water,
      this.player,
      this.physics,
      this.camera,
      this.input,
      this.scene,
      () => ({
        temperature: this.mutations.survival.ambient,
        hour: this.mutations.survival.hour,
        rain: this.weather.sample(
          this.player.position.x,
          this.player.position.z,
        ).precipitation,
      }),
    );
    this.combat = new CombatSystem(
      this.mutations,
      this.physics,
      this.player,
      this.camera,
      this.input,
      this.look,
      this.animals,
      this.buildings,
      this.gathering,
      this.scene,
    );
    this.combat.onSwing = () => {
      this.gatheringHUD.swing();
      this.heldItems.swing();
    };
    this.input.onToggleInventory = () => this.toggleInventory();
    const closeSkills = () => {
      this.skillsUI.hide();
      this.input.resumeAfterOverlay();
    };
    this.skillsUI = new ProgressionUI(this.mutations, closeSkills, () =>
      this.input.onToggleSkills(),
    );
    this.input.onToggleSkills = () => {
      if (this.skillsUI.isOpen) {
        closeSkills();
        return;
      }

      if (
        !this.spawn.ready ||
        this.loadingSave ||
        this.failed ||
        this.mutations.survival.dead
      )
        return;

      if (this.inventoryUI.isOpen && !this.inventoryUI.hide()) return;
      if (this.containerUI.isOpen && !this.containerUI.hide()) return;

      this.fireUI.hide();
      this.builder.exit();

      if (this.flying) this.toggleFly();

      this.input.release();
      this.input.suspended = true;
      this.player.stopMovement();
      this.controls.stop();

      this.skillsUI.show();
    };
    this.input.onEscape = () => {
      if (!this.uiController.closePanel()) return false;

      this.input.resumeAfterOverlay();
      return true;
    };
    this.input.onCloseInventory = () => {
      if (this.uiController.closePanel()) {
        this.input.resumeAfterOverlay();
        return true;
      }

      if (this.skillsUI.isOpen) {
        closeSkills();
        return true;
      }

      if (this.mutations.survival.dead) return true;
      if (this.fireUI.isOpen) {
        this.closeFire();
        return true;
      }
      if (this.containerUI.isOpen) {
        this.closeContainer();
        return true;
      }
      if (this.builder.escape()) return true;
      if (!this.inventoryUI.isOpen) return false;
      this.toggleInventory();
      return true;
    };
    this.input.onToggleBuilding = () => this.toggleBuilding();
    this.input.onSecondary = () => {
      if (this.builder.active) this.builder.exit();
      else if (this.input.active && !this.combat.usesSecondary) this.useItem();
    };
    this.mutations.crafting.onComplete = (name, quantity) => {
      this.inventoryUI.message(
        `Crafted ${quantity} × ${name}. Ready in your pack.`,
      );
      this.survivalHUD.message(`Crafted ${quantity} × ${name}`);
    };
    this.gathering.onBlocked = (message) => this.survivalHUD.message(message);
    this.gathering.onReward = (amount, material) =>
      this.gatheringHUD.reward(amount, material);
    this.gathering.onSwing = () => {
      this.gatheringHUD.swing();
      this.heldItems.swing();
    };
    this.input.onAttackEnd = () => {
      void this.mutations
        .flush()
        .catch(() =>
          this.survivalHUD.message(
            "Local save failed. Check the save status in Settings.",
          ),
        );
    };
    this.input.onToggleFly = () => this.toggleFly();
    this.input.onActiveChange = (active) => {
      if (active) this.metrics.reset();

      this.view.setActive(active);
    };
    this.syncSeed();
    this.beginSpawn(
      false,
      this.mutations.survival.dead ? undefined : this.mutations.playerPosition,
    );
    this.world.update(this.camera, this.mutations.survival.hour);
    performance.mark("terra.warmup.start");
    await this.effects.warm(this.renderer, this.camera, this.scene);
    await this.heldItems.warm(this.renderer, this.camera, this.scene);
    await this.fishing.warm(this.renderer, this.scene);
    await this.buildings.renderer.warm(this.renderer, this.camera, this.scene);
    await this.stationEffects.warm(this.renderer, this.camera, this.scene);
    await this.combat.warm(this.renderer, this.scene);
    await this.weather.renderer.warm(this.renderer);
    await this.underground.warm(this.renderer, this.camera);
    performance.measure("terra.effectsWarmup", "terra.warmup.start");
    this.view.initialize(!import.meta.env.DEV);
    this.renderPreparation = new RenderPreparation(
      this.renderer,
      this.scene,
      this.camera,
      new URLSearchParams(location.search).get("renderPreparation") !== "off",
      this.world.streaming,
    );
    this.renderPreparation.isStartupRelevant = (mesh) =>
      !this.startup.ready && this.world.chunks.isStartupMesh(mesh);
    this.world.chunks.supersedeDecoration = (mesh) =>
      this.renderPreparation.supersede(mesh);
    this.world.chunks.prepareDecorations = (root) =>
      this.renderPreparation.enqueue(root);
    for (const chunk of this.world.chunks.chunks.values())
      this.renderPreparation.enqueue(chunk.group);
    this.profiling = new EngineProfiler({
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      input: this.input,
      world: this.world,
      physics: this.physics,
      terrainPhysics: this.terrainPhysics,
      player: this.player,
      animals: this.animals,
      weather: this.weather,
      underground: this.underground,
      buildings: this.buildings,
      store: this.mutations,
      physicsDebug: this.physicsDebug,
      preparation: this.renderPreparation,
      zones: [
        { target: this.look, method: "look", name: "player.camera.look" },
        {
          target: this.controls,
          method: "update",
          name: "player.debug-camera",
        },
        { target: this.combat, method: "step", name: "combat.step" },
        { target: this.combat, method: "render", name: "animation.combat" },
        {
          target: this.heldItems,
          method: "update",
          name: "animation.held-items",
        },
        { target: this.effects, method: "update", name: "effects.harvesting" },
        { target: this.fishing, method: "fixedStep", name: "water.fishing" },
        {
          target: this.fishing,
          method: "render",
          name: "water.fishing.render",
        },
        {
          target: this.player.swimming,
          method: "step",
          name: "water.swimming",
        },
        {
          target: this.waterPresentation,
          method: "update",
          name: "water.presentation",
        },
        { target: this.builder, method: "update", name: "buildings.preview" },
        {
          target: this.interaction,
          method: "update",
          name: "interaction.queries",
        },
        { target: this.gathering, method: "update", name: "harvesting.update" },
        { target: this.food, method: "update", name: "food.streaming" },
        { target: this.inventoryUI, method: "update", name: "ui.inventory" },
        { target: this.containerUI, method: "update", name: "ui.storage" },
        { target: this.fireUI, method: "update", name: "ui.campfire" },
        { target: this.needsUI, method: "update", name: "ui.needs" },
        { target: this.hud, method: "update", name: "ui.stats" },
        { target: this.survivalHUD, method: "update", name: "ui.survival" },
        {
          target: this.mutations.survival,
          method: "step",
          name: "survival.update",
        },
        {
          target: this.mutations.crafting,
          method: "update",
          name: "crafting.update",
        },
        {
          target: this.mutations.stations,
          method: "update",
          name: "stations.update",
        },
      ],
    });
    this.bindUI();
    const backend = this.renderer.backend as unknown as {
      isWebGPUBackend?: boolean;
    };
    this.view.setBackend(Boolean(backend.isWebGPUBackend));
    this.renderer.setAnimationLoop((time: number) => {
      try {
        this.frame(time);
      } catch (error) {
        this.fail(error);
      }
    });
  }
  private settingsLoad?: Promise<void>;
  private prepareSettings(): Promise<void> {
    return (this.settingsLoad ??= this.buildSettings().catch((error) => {
      this.settingsLoad = undefined;
      this.panel?.dispose();
      this.testTools?.dispose();
      this.waterDebug?.dispose();
      this.exploration?.dispose();
      this.animalDebug?.dispose();
      this.waterDebug = undefined;
      this.exploration = undefined;
      this.animalDebug = undefined;
      this.survivalHUD.message(`Unable to load settings: ${String(error)}`);
    }));
  }
  private settingsContext() {
    const owner = this;
    return {
      get disposed() {
        return owner.disposed;
      },
      get panel() {
        return owner.panel;
      },
      set panel(value: Engine["panel"]) {
        owner.panel = value;
      },
      get view() {
        return owner.view;
      },
      get config() {
        return owner.config;
      },
      get controls() {
        return owner.controls;
      },
      get regenerate() {
        return owner.regenerate.bind(owner);
      },
      get world() {
        return owner.world;
      },
      get quality() {
        return owner.quality;
      },
      get weather() {
        return owner.weather;
      },
      get testTools() {
        return owner.testTools;
      },
      set testTools(value: Engine["testTools"]) {
        owner.testTools = value;
      },
      get mutations() {
        return owner.mutations;
      },
      get inventoryUI() {
        return owner.inventoryUI;
      },
      get containerUI() {
        return owner.containerUI;
      },
      get skillsUI() {
        return owner.skillsUI;
      },
      get uiController() {
        return owner.uiController;
      },
      get fireUI() {
        return owner.fireUI;
      },
      get builder() {
        return owner.builder;
      },
      get flying() {
        return owner.flying;
      },
      get toggleFly() {
        return owner.toggleFly.bind(owner);
      },
      get input() {
        return owner.input;
      },
      get player() {
        return owner.player;
      },
      get underground() {
        return owner.underground;
      },
      get camera() {
        return owner.camera;
      },
      get physicsDebug() {
        return owner.physicsDebug;
      },
      get profiling() {
        return owner.profiling;
      },
      get waterDebug() {
        return owner.waterDebug;
      },
      set waterDebug(value: Engine["waterDebug"]) {
        owner.waterDebug = value;
      },
      get scene() {
        return owner.scene;
      },
      get survivalHUD() {
        return owner.survivalHUD;
      },
      get inspectWater() {
        return owner.inspectWater.bind(owner);
      },
      get inspectSpring() {
        return owner.inspectSpring.bind(owner);
      },
      get beginSpawn() {
        return owner.beginSpawn.bind(owner);
      },
      get exploration() {
        return owner.exploration;
      },
      set exploration(value: Engine["exploration"]) {
        owner.exploration = value;
      },
      get inspectPlacedBuilding() {
        return owner.inspectPlacedBuilding.bind(owner);
      },
      get combat() {
        return owner.combat;
      },
      get respawn() {
        return owner.respawn.bind(owner);
      },
      get look() {
        return owner.look;
      },
      get approachResource() {
        return owner.approachResource.bind(owner);
      },
      get resetSavedWorld() {
        return owner.resetSavedWorld.bind(owner);
      },
      get createVerticalDemo() {
        return owner.createVerticalDemo.bind(owner);
      },
      get inspectBuildingSite() {
        return owner.inspectBuildingSite.bind(owner);
      },
      get completeTestShelter() {
        return owner.completeTestShelter.bind(owner);
      },
      get animalDebug() {
        return owner.animalDebug;
      },
      set animalDebug(value: Engine["animalDebug"]) {
        owner.animalDebug = value;
      },
      get animals() {
        return owner.animals;
      },
      get animalMetrics() {
        return owner.animalMetrics;
      },
      set animalMetrics(value: Engine["animalMetrics"]) {
        owner.animalMetrics = value;
      },
      get feetPosition() {
        return owner.feetPosition.bind(owner);
      },
      get food() {
        return owner.food;
      },
    };
  }
  private async buildSettings(): Promise<void> {
    const { buildGameSettings } = await import("../ui/GameSettings");
    await buildGameSettings(this.settingsContext());
  }
  private bindUI(): void {
    this.input.onLookHintChange = (text) => this.view.setLookHint(text);
    const opts = { signal: this.aborted.signal };
    this.view.bind(
      {
        explore: () => {
          if (this.spawn.ready && !this.mutations.survival.dead)
            this.input.lock();
        },
        respawn: () => this.respawn(),
        inventory: () => this.toggleInventory(),
        regenerate: (seed) => {
          this.config.seed = seed || defaultConfig.seed;
          void this.regenerate();
        },
        settings: (open) => {
          if (open) void this.prepareSettings();
        },
      },
      this.aborted.signal,
    );
    window.addEventListener(
      "resize",
      () => {
        this.camera.aspect = innerWidth / innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(innerWidth, innerHeight);
      },
      opts,
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        this.previousTime = 0;
        this.physics.resetClock();
        if (document.hidden) {
          this.mutations.survival.onChange();
          void this.mutations.flush().catch(() => {});
        }
      },
      opts,
    );
    window.addEventListener("pagehide", () => this.dispose(), {
      ...opts,
      once: true,
    });
  }
  private setLoading(visible: boolean, title = "", detail = ""): void {
    this.view.setLoading(visible, title, detail);
  }
  private inspectWater(): void {
    let target: Vec3 | null = null,
      best = Infinity;
    const g = this.world.generator,
      size = this.config.chunkSize;
    for (const [key, chunk] of this.world.chunks.chunks) {
      const [cx, cz] = key.split(",").map(Number),
        a = chunk.data.waterPositions;
      if (!a) continue;
      for (let i = 0; i < a.length; i += 27) {
        const x = cx * size + a[i],
          z = cz * size + a[i + 2],
          level = a[i + 1],
          d = Math.hypot(
            x - this.player.position.x,
            z - this.player.position.z,
          );
        if (d < best && level - g.height(x, z) > 1.5) {
          best = d;
          target = [x, level, z];
        }
      }
    }
    if (!target) {
      this.survivalHUD.message(
        "No deep inland water in loaded chunks. Explore a valley or lake first.",
      );
      return;
    }
    for (let radius = 4; radius <= 48; radius += 3)
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8,
          x = target[0] + Math.cos(angle) * radius,
          z = target[2] + Math.sin(angle) * radius,
          s = g.surface(x, z);
        if (
          s.height > Math.max(g.waterLevel(x, z), target[1]) + 0.3 &&
          s.slope < 0.6
        ) {
          this.spawnLookAt = target;
          this.beginSpawn(false, [x, s.height + 0.1, z]);
          this.survivalHUD.message(
            "Water inspection: walk into deep water to swim; C dives, Space surfaces.",
          );
          return;
        }
      }
    this.survivalHUD.message("No safe bank near this water sample.");
  }
  private inspectSpring(): void {
    if (!this.spawn.ready || this.mutations.survival.dead) return;
    const springs = [...this.world.chunks.chunks.values()].flatMap(
      (c) => c.data.riverSprings ?? [],
    );
    const spring = springs.sort(
      (a, b) =>
        Math.hypot(a.x - this.player.position.x, a.z - this.player.position.z) -
        Math.hypot(b.x - this.player.position.x, b.z - this.player.position.z),
    )[0];
    if (!spring) {
      this.survivalHUD.message(
        "No river spring in loaded chunks. Explore uphill along a river.",
      );
      return;
    }
    const g = this.world.generator.implementation;
    if (
      !(g instanceof ContinentalGenerator) ||
      !(g.hydrology instanceof RiverHydrology)
    )
      return;
    const h = g.hydrology,
      r = h.feature(
        Math.round(spring.x / h.spacing),
        Math.round(spring.z / h.spacing),
      ).river;
    if (!r) return;
    const view = h.centerAt(
      r,
      Math.min(0.4, (spring.width + 7) / Math.hypot(r.bx - r.ax, r.bz - r.az)),
    );
    if (!this.flying) this.toggleFly();
    this.input.clear();
    this.controls.stop();
    this.camera.position.set(
      view.x,
      Math.max(spring.y + 3.2, g.height(view.x, view.z) + 3),
      view.z,
    );
    this.camera.lookAt(spring.x, spring.y + 0.65, spring.z);
    this.look.syncAngles();
    this.survivalHUD.message(
      `River spring ${spring.x.toFixed(0)}, ${spring.z.toFixed(0)} · F3 returns to your player.`,
    );
  }
  private beginSpawn(keepCandidate = false, preferred?: Vec3): void {
    this.uiController.closePanel();
    this.startup.begin();
    this.world.chunks.startupLoading = true;
    this.combat?.reset();
    this.fireUI?.hide();
    this.food?.clear();
    this.animals?.clear();
    this.lastGrounded = null;
    this.builder?.exit();
    if (this.containerUI?.isOpen) this.containerUI.hide(true);
    this.buildings?.clear();
    if (this.inventoryUI?.isOpen) this.inventoryUI.hide(true);
    this.input.suspended = false;
    this.mutations.survival.cancelUse();
    this.gathering.clear();
    this.gatheringHUD.clearFeedback();
    this.input.release();
    this.controls.stop();
    this.flying = false;
    this.view.setFlight(false);
    this.beacon?.dispose(this.physics, this.interaction);
    this.beacon = null;
    this.spawn.begin(this.world.generator, keepCandidate, preferred);
    this.world.chunks.pinnedPosition = this.spawn.anchor;
    this.camera.position
      .copy(this.spawn.anchor)
      .add(new THREE.Vector3(0, 3, 0));
    this.camera.lookAt(
      this.spawn.anchor.x,
      this.spawn.anchor.y + 1.6,
      this.spawn.anchor.z - 10,
    );
    this.look.syncAngles();
    this.setLoading(
      true,
      "Preparing your first steps",
      "Loading solid ground and a clear, dry spawn point.",
    );
    this.view.setFlight(false);
  }
  private finishSpawn(): void {
    this.look.follow(this.player, 1, 0, true);
    if (this.spawnLookAt) {
      this.camera.lookAt(...this.spawnLookAt);
      this.look.syncAngles();
      this.spawnLookAt = null;
    }
    if (this.config.seed === "blank") {
      this.world.chunks.pinnedPosition = this.player.position;
      return;
    }
    const anchor = this.spawn.anchor;
    const hit = this.physics.ground(anchor.x, anchor.z - 2.2, anchor.y + 100);
    const y = hit ? anchor.y + 100 - hit.timeOfImpact : anchor.y;
    this.beacon = new SpawnBeacon(
      this.scene,
      this.physics,
      this.interaction,
      anchor.x,
      y,
      anchor.z - 2.2,
      () =>
        this.survivalHUD.message(
          "Survey beacon online. This is where your journey begins.",
        ),
    );
    this.world.chunks.pinnedPosition = this.player.position;
  }
  private finishLoading(): void {
    this.metrics.reset();
    if (this.mutations.survival.dead) this.onDeath();
    else if (this.resumeOnSpawn) {
      this.resumeOnSpawn = false;
      this.input.resumeAfterOverlay();
    }
    if (this.mutations.notice) this.survivalHUD.message(this.mutations.notice);
  }
  private respawn(): void {
    if (this.failed) return;
    try {
      const dead = this.mutations.survival.dead;
      if (!dead && !import.meta.env.DEV) return;
      const preferred = dead
        ? this.mutations.survival.respawnPosition()
        : undefined;
      if (dead) {
        this.mutations.survival.respawn();
        this.resumeOnSpawn = true;
      }
      this.beginSpawn(!preferred, preferred);
    } catch (error) {
      this.fail(error);
    }
  }
  private toggleFly(): void {
    if (
      !import.meta.env.DEV ||
      this.mutations.survival.dead ||
      !this.spawn.ready
    )
      return;
    this.builder?.exit();
    this.input.clear();
    this.controls.stop();
    this.physics.resetClock();
    this.flying = !this.flying;
    this.view.setFlight(this.flying);
    if (this.flying) {
      this.savedRotation.copy(this.camera.quaternion);
      this.player.setEnabled(false);
    } else {
      this.player.setEnabled(true);
      this.camera.quaternion.copy(this.savedRotation);
      this.look.syncAngles();
      this.look.follow(this.player, 1, 0, true);
    }
    this.view.setFlight(this.flying);
    this.survivalHUD.message(
      this.flying
        ? "Debug flight. Your player stays safely on the ground."
        : "First person restored.",
    );
  }
  private toggleInventory(): void {
    this.uiController.closePanel();
    if (this.skillsUI?.isOpen) {
      this.skillsUI.hide();
      this.input.resumeAfterOverlay();
    }
    if (
      !this.spawn.ready ||
      this.loadingSave ||
      this.failed ||
      this.mutations.survival.dead
    )
      return;
    if (this.fireUI.isOpen) {
      this.closeFire();
      return;
    }
    if (this.containerUI.isOpen) {
      this.closeContainer();
      return;
    }
    if (this.builder.active) this.builder.exit();
    if (this.inventoryUI.isOpen) {
      if (!this.inventoryUI.hide()) return;
      this.input.resumeAfterOverlay();
    } else {
      if (this.flying) this.toggleFly();
      this.input.release();
      this.input.suspended = true;
      this.controls.stop();
      this.player.stopMovement();
      this.gathering.targeting.clear();
      this.inventoryUI.show();
      this.view.hideSettings();
    }
  }
  private closeContainer(): void {
    if (!this.containerUI.hide()) return;
    this.input.resumeAfterOverlay();
  }
  private toggleBuilding(): void {
    if (this.player.ladder.active) {
      this.survivalHUD.message(
        "Press Space to release the ladder before building.",
      );
      return;
    }
    if (
      !this.spawn.ready ||
      this.loadingSave ||
      this.failed ||
      this.inventoryUI.isOpen ||
      this.containerUI.isOpen ||
      this.fireUI.isOpen ||
      this.mutations.survival.dead
    )
      return;
    if (this.builder.active) {
      this.builder.exit();
      return;
    }
    if (this.flying) this.toggleFly();
    const item = this.mutations.inventory.get(
      30 + this.mutations.selectedSlot,
    )?.itemId;
    this.view.hideSettings();
    this.mutations.survival.cancelUse();
    this.builder.enter(
      item === "wooden-storage-box"
        ? "storage-box"
        : item === "campfire"
          ? "campfire"
          : item === "sleeping-bag"
            ? "sleeping-bag"
            : item === "torch"
              ? "torch"
              : undefined,
    );
    this.input.lock();
  }
  private syncSeed(): void {
    this.panel?.setSeed(this.config.seed);
    this.view.setSeed(this.config.seed);
  }
  private async regenerate(): Promise<void> {
    const revision = ++this.worldRevision;
    try {
      this.loadingSave = true;
      this.failed = false;
      this.view.setRecoverableError(false);
      this.config.seed = String(this.config.seed).trim() || defaultConfig.seed;
      this.input.release();
      this.player.setEnabled(false);
      this.gathering.clear();
      this.beacon?.dispose(this.physics, this.interaction);
      this.beacon = null;
      this.setLoading(
        true,
        "Loading your world",
        "Restoring gathered resources and saved changes for this seed.",
      );
      if (
        !(await this.mutations.loadSeed(this.config.seed, {
          ...this.config,
          generatorVersion: 2,
        })) ||
        revision !== this.worldRevision ||
        this.disposed
      )
        return;
      applyGenerationMetadata(this.config, this.mutations.generation);
      applyUndergroundConfig(this.config, this.mutations);
      this.world.regenerate();
      this.terrainPhysics.reset();
      this.syncSeed();
      this.beginSpawn(
        false,
        this.mutations.survival.dead
          ? undefined
          : this.mutations.playerPosition,
      );
    } catch (error) {
      this.fail(error);
    } finally {
      if (revision === this.worldRevision) this.loadingSave = false;
    }
  }
  private async resetSavedWorld(): Promise<void> {
    if (this.loadingSave || !this.mutations.ready) return;
    this.loadingSave = true;
    this.input.release();
    this.player.setEnabled(false);
    this.gathering.clear();
    this.setLoading(
      true,
      "Resetting local progress",
      "Restoring the untouched procedural world.",
    );
    try {
      await this.mutations.resetCurrentWorld();
      this.beacon?.dispose(this.physics, this.interaction);
      this.beacon = null;
      applyGenerationMetadata(this.config, this.mutations.generation);
      applyUndergroundConfig(this.config, this.mutations);
      this.world.regenerate();
      this.terrainPhysics.reset();
      this.beginSpawn();
    } catch (error) {
      this.fail(error);
    } finally {
      this.loadingSave = false;
    }
  }
  /** Developer convenience: move beside a real generated resource, never spawn a copy. */
  private approachResource(kind: ResourceKind): void {
    if (!this.spawn.ready || this.loadingSave) return;
    if (this.flying) this.toggleFly();
    this.input.release();
    const candidates = [...this.world.chunks.chunks.values()]
      .flatMap((chunk) =>
        [...chunk.resourceInstances.values()]
          .filter((resource) => resource.kind === kind && !resource.removed)
          .map((resource) => ({
            chunk,
            resource,
            x: chunk.group.position.x + resource.detail.x,
            z: chunk.group.position.z + resource.detail.z,
          })),
      )
      .sort(
        (a, b) =>
          Math.hypot(
            a.x - this.player.position.x,
            a.z - this.player.position.z,
          ) -
          Math.hypot(
            b.x - this.player.position.x,
            b.z - this.player.position.z,
          ),
      );
    const shape = new RAPIER.Capsule(
      this.player.config.standingHeight / 2 - this.player.config.radius,
      this.player.config.radius,
    );
    for (const candidate of candidates) {
      const d = candidate.resource.detail,
        radius =
          kind === "tree"
            ? 0.65 * d.scale + 1.5
            : kind === "bush"
              ? 1.4 * d.scale + 1
              : 1.8 * 1.3 * d.scale + 0.8;
      for (let i = 0; i < 12; i++) {
        const angle = (i * Math.PI) / 6,
          x = candidate.x + Math.sin(angle) * radius,
          z = candidate.z + Math.cos(angle) * radius;
        if (!this.terrainPhysics.hasSupport(x, z, 0.8)) continue;
        const ground = this.physics.ground(x, z, d.y + 100);
        if (!ground || ground.normal.y < 0.78) continue;
        const y = d.y + 100 - ground.timeOfImpact;
        if (
          this.physics.world.intersectionWithShape(
            { x, y: y + 1.02, z },
            { x: 0, y: 0, z: 0, w: 1 },
            shape,
            undefined,
            PLAYER_QUERY,
            this.player.collider,
            this.player.body,
          )
        )
          continue;
        this.player.teleport(x, y + 0.12, z);
        this.look.follow(this.player, 1, 0, true);
        this.camera.lookAt(
          candidate.x,
          d.y + (kind === "tree" ? 1.5 : 0.5 * d.scale),
          candidate.z,
        );
        this.look.syncAngles();
        this.survivalHUD.message(
          `Ready to inspect a procedural ${kind === "tree" ? "tree" : kind === "bush" ? "fiber bush" : "boulder"}. Equip a tool or use hands, then hold LMB.`,
        );
        return;
      }
    }
    this.survivalHUD.message(
      "No clear approach to a loaded resource nearby. Walk farther and try again.",
    );
  }
  /** Workshop shortcuts use the same placement transactions and physical checks as B. */
  private inspectBuildingSite(): void {
    if (!this.spawn.ready || this.loadingSave) return;
    this.builder.exit();
    if (this.flying) this.toggleFly();
    this.input.release();
    const origin = this.player.position.clone();
    for (let radius = 8; radius <= 50; radius += 6)
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8,
          x = origin.x + Math.sin(a) * radius,
          z = origin.z + Math.cos(a) * radius,
          from = origin.y + 200;
        const samples = [
          ...[
            [0, 0],
            [-1.47, -1.47],
            [1.47, -1.47],
            [1.47, 1.47],
            [-1.47, 1.47],
          ],
        ].map(([dx, dz]) => {
          const hit = this.terrainPhysics.hasSupport(x + dx, z + dz, 0.1)
            ? this.physics.ground(x + dx, z + dz, from)
            : null;
          return hit
            ? { height: from - hit.timeOfImpact, normalY: hit.normal.y }
            : null;
        });
        if (
          samples.some(
            (s) => !s || s.height < this.world.generator.waterLevel(x, z) + 0.2,
          )
        )
          continue;
        const valid = samples as {
            height: number;
            normalY: number;
          }[],
          p: BuildingPlacement = {
            type: "foundation",
            position: [x, Math.max(...valid.map((s) => s.height)) + 0.18, z],
            yaw: 0,
            grounded: true,
            supportIds: [],
          };
        if (
          !terrainPlacementCheck(p, valid).ok ||
          !this.buildings.physics.validate(p, this.player.collider).ok
        )
          continue;
        if (this.lookAtBuildingPoint([x, valid[0].height, z], 4.0)) {
          this.survivalHUD.message(
            "Clear 3 × 3 m site. Enter world, press B, then place a foundation.",
          );
          return;
        }
      }
    this.survivalHUD.message(
      "No clear level patch loaded nearby. Walk farther and try again.",
    );
  }
  private createVerticalDemo(): void {
    if (!this.spawn.ready || !this.mutations.buildings.canEdit()) return;
    this.inspectBuildingSite();
    const direction = this.camera.getWorldDirection(new THREE.Vector3());
    const hit = this.physics.world.castRay(
      new RAPIER.Ray(this.camera.position, direction),
      6,
      true,
      undefined,
      PLAYER_QUERY,
      this.player.collider,
    );
    if (!hit) return;
    const point = this.camera.position
        .clone()
        .addScaledVector(direction, hit.timeOfImpact),
      heights: number[] = [];
    for (const [dx, dz] of [
      [0, 0],
      [-1.47, -1.47],
      [1.47, -1.47],
      [1.47, 1.47],
      [-1.47, 1.47],
    ]) {
      const h = this.physics.ground(point.x + dx, point.z + dz, point.y + 20);
      if (!h) return;
      heights.push(point.y + 20 - h.timeOfImpact);
    }
    const service = this.mutations.buildings;
    const place = (p: BuildingPlacement) => {
      const result = service.place(p, () => this.builder.validate(p));
      if (!result.ok) {
        this.survivalHUD.message(result.error ?? "Cannot build the demo.");
        return undefined;
      }
      return service.get(result.id!)!;
    };
    const root = place({
      type: "foundation",
      position: [point.x, Math.max(...heights) + 0.18, point.z],
      yaw: 0,
      grounded: true,
      supportIds: [],
    });
    if (!root) return;
    const wall = place(
      snapPlacement(buildingRegistry.get("wall")!, root, "edge-0-wall")!,
    );
    if (!wall) return;
    const frame = place(
      snapPlacement(buildingRegistry.get("hatch-frame")!, wall, "top")!,
    );
    if (!frame) return;
    const hatch = place(
      snapPlacement(buildingRegistry.get("hatch")!, frame, "hatch")!,
    );
    if (!hatch) return;
    const ladder = place(
      snapPlacement(buildingRegistry.get("ladder")!, frame, "ladder")!,
    );
    if (!ladder) return;
    service.toggle(hatch.id);
    this.buildings.update(
      this.camera.position,
      this.player.position,
      this.config.chunkSize * 3,
      performance.now() / 1000,
      0,
    );
    this.inspectPlacedBuilding("ladder");
    this.survivalHUD.message(
      "Demo built with normal wood costs. E attaches, W/S climbs; Space releases. Hatch starts open.",
    );
  }
  private lookAtBuildingPoint(
    point: Vec3,
    distance = 3,
    targetId?: string,
    startAngle = 0,
    groundCeiling?: number,
  ): boolean {
    const shape = new RAPIER.Capsule(
      this.player.config.standingHeight / 2 - this.player.config.radius,
      this.player.config.radius,
    );
    for (let i = 0; i < 16; i++) {
      const angle = startAngle + (i * Math.PI) / 8,
        x = point[0] + Math.sin(angle) * distance,
        z = point[2] + Math.cos(angle) * distance;
      if (!this.terrainPhysics.hasSupport(x, z, 0.8)) continue;
      const from = groundCeiling ?? point[1] + 100,
        hit =
          groundCeiling === undefined
            ? this.physics.ground(x, z, from)
            : this.physics.world.castRayAndGetNormal(
                new RAPIER.Ray({ x, y: from, z }, { x: 0, y: -1, z: 0 }),
                20,
                true,
                undefined,
                PLAYER_QUERY,
                this.player.collider,
              );
      if (!hit || hit.normal.y < 0.78) continue;
      const y = from - hit.timeOfImpact;
      if (
        this.physics.world.intersectionWithShape(
          { x, y: y + 1.02, z },
          rotation(0),
          shape,
          undefined,
          PLAYER_QUERY,
          this.player.collider,
          this.player.body,
        )
      )
        continue;
      if (targetId) {
        const eye = { x, y: y + 1.65, z },
          direction = new THREE.Vector3(
            point[0] - eye.x,
            point[1] - eye.y,
            point[2] - eye.z,
          ),
          length = direction.length();
        direction.normalize();
        const sight = this.physics.world.castRay(
          new RAPIER.Ray(eye, direction),
          length + 0.2,
          true,
          undefined,
          PLAYER_QUERY,
          this.player.collider,
        );
        if (
          !sight ||
          this.buildings.physics.colliderOwners.get(sight.collider.handle) !==
            targetId
        )
          continue;
      }
      this.player.teleport(x, y + 0.1, z);
      this.look.follow(this.player, 1, 0, true);
      this.camera.lookAt(...point);
      this.look.syncAngles();
      return true;
    }
    return false;
  }
  private inspectPlacedBuilding(type: BuildingType): void {
    if (!this.spawn.ready || this.loadingSave) return;
    this.builder.exit();
    if (this.flying) this.toggleFly();
    this.input.release();
    const candidates = [...this.mutations.buildings.pieces.values()]
      .filter((p) => p.type === type)
      .sort(
        (a, b) =>
          Math.hypot(
            a.position[0] - this.player.position.x,
            a.position[2] - this.player.position.z,
          ) -
          Math.hypot(
            b.position[0] - this.player.position.x,
            b.position[2] - this.player.position.z,
          ),
      );
    for (const p of candidates) {
      const climb = buildingRegistry.get(p.type)?.climb,
        pose = this.buildings.physics.poses(p)[0],
        point = climb
          ? worldPoint(
              [
                climb.offset[0],
                climb.offset[1] + climb.height * 0.45,
                climb.offset[2] + 0.58,
              ],
              p.position,
              p.yaw,
            )
          : ([pose.position.x, pose.position.y, pose.position.z] as Vec3);
      if (
        this.lookAtBuildingPoint(
          point,
          climb ? 1.4 : 2.4,
          p.id,
          climb ? p.yaw + Math.PI : 0,
          climb ? p.position[1] + 0.5 : undefined,
        )
      ) {
        this.survivalHUD.message(
          "Enter world, then E to interact with this structure.",
        );
        return;
      }
    }
    this.survivalHUD.message(
      "No accessible placed structure of this type nearby.",
    );
  }
  private completeTestShelter(): void {
    if (!this.spawn.ready || this.loadingSave) return;
    this.builder.exit();
    const service = this.mutations.buildings,
      foundation = service
        .nearby(this.player.position.x, this.player.position.z, 12)
        .filter((p) => p.type === "foundation")
        .sort(
          (a, b) =>
            Math.hypot(
              a.position[0] - this.player.position.x,
              a.position[2] - this.player.position.z,
            ) -
            Math.hypot(
              b.position[0] - this.player.position.x,
              b.position[2] - this.player.position.z,
            ),
        )[0];
    if (!foundation) {
      this.survivalHUD.message("Place a square foundation nearby first.");
      return;
    }
    const attach = (type: BuildingType, parentId: string, socket: string) => {
      const parent = service.get(parentId)!,
        p = snapPlacement(buildingRegistry.get(type)!, parent, socket, 0);
      if (!p) return undefined;
      const existing = [...service.pieces.values()].find(
        (other) =>
          (other.type === type ||
            (["wall", "doorway"].includes(type) &&
              ["wall", "doorway"].includes(other.type))) &&
          other.position.every((v, i) => Math.abs(v - p.position[i]) < 0.025),
      );
      if (existing) return existing.id;
      return service.place(p, () =>
        this.buildings.physics.validate(p, this.player.collider),
      ).id;
    };
    const walls = [0, 1, 2, 3].map((i) =>
      attach(i === 2 ? "doorway" : "wall", foundation.id, `edge-${i}-wall`),
    );
    for (const id of walls)
      if (id && service.get(id)?.type === "doorway")
        attach("door", id, "opening");
    if (walls[0]) attach("roof", walls[0], "top");
    this.survivalHUD.message(
      "Workshop placement checked support, collisions and costs. Add storage or a campfire with B.",
    );
  }
  private frame(time: number): void {
    const frameStarted = performance.now();
    if (document.hidden || this.failed || this.loadingSave) {
      this.profiling?.cancelComparison();
      this.previousTime = 0;
      return;
    }
    const rawDelta = this.previousTime
      ? (time - this.previousTime) / 1000
      : 1 / 60;
    this.profiling.beginFrame();
    try {
      const dt = Math.min(rawDelta, 0.05);
      this.world.streaming.beginFrame();
      if (this.previousTime) this.metrics.record(rawDelta * 1000);
      this.previousTime = time;
      const updateZone = profiler.begin("game.update");
      const diagnosticsPaused =
        this.profiling.panel && !this.profiling.simulationActive;
      this.look.look(dt);
      if (this.flying) this.controls.update(dt);
      this.terrainPhysics.setLocalSimulationDistance(
        this.config.simulationDistance ?? 160,
      );
      this.terrainPhysics.update(
        this.spawn.ready ? this.player.position : this.spawn.anchor,
      );
      const weatherActive =
        !diagnosticsPaused &&
        this.spawn.ready &&
        !this.flying &&
        !this.mutations.survival.dead &&
        (this.input.active ||
          this.inventoryUI.isOpen ||
          this.containerUI.isOpen ||
          this.fireUI.isOpen ||
          this.builder.active ||
          this.profiling.simulationActive);
      this.underground.update(
        dt,
        this.spawn.ready ? this.player.position : this.spawn.anchor,
        this.camera,
        this.mutations.survival.hour,
        this.mutations.weather.time,
        weatherActive,
      );
      this.weather.renderer.underground =
        this.world.underground > 0 ||
        this.water.query(
          this.camera.position.x,
          this.camera.position.y,
          this.camera.position.z,
        ).isInside;
      this.weather.update(
        rawDelta,
        weatherActive,
        this.mutations.survival.sheltered,
        this.mutations.survival.hour,
      );
      this.water.beginFrame();
      this.world.update(this.camera, this.mutations.survival.hour, true);
      this.animals.config.simulationRadius =
        this.config.simulationDistance ?? 160;
      this.animals.config.sleepRadius =
        this.animals.config.simulationRadius + 45;
      this.buildings.update(
        this.camera.position,
        this.spawn.ready ? this.player.position : this.spawn.anchor,
        this.config.chunkSize *
          Math.min(this.config.renderDistance, this.config.detailDistance ?? 3),
        time / 1000,
        dt,
        this.config.simulationDistance ?? 160,
      );
      this.physics.advance(
        rawDelta,
        (fixedDt) => {
          const simulating =
            !diagnosticsPaused &&
            this.spawn.ready &&
            !this.flying &&
            !this.mutations.survival.dead &&
            (this.input.active ||
              this.inventoryUI.isOpen ||
              this.containerUI.isOpen ||
              this.fireUI.isOpen ||
              this.builder.active ||
              this.profiling.simulationActive);
          const fighting =
            !this.player.ladder.active &&
            this.input.active &&
            this.spawn.ready &&
            !this.flying &&
            !this.builder.active &&
            !this.inventoryUI.isOpen &&
            !this.containerUI.isOpen &&
            !this.fireUI.isOpen &&
            !this.mutations.survival.dead &&
            !this.mutations.survival.useRemaining;
          this.combat.step(fixedDt, fighting, simulating);
          this.combat.hitboxes.captureMotion();
          this.animals.fixedStep(fixedDt, simulating);
          this.fishing.fixedStep(fixedDt, fighting);
          const input =
            this.input.active && !this.flying
              ? PlayerController.readInput(this.input)
              : this.idleInput;
          this.player.ladder.paused =
            !this.input.active ||
            this.inventoryUI.isOpen ||
            this.containerUI.isOpen ||
            this.fireUI.isOpen;
          this.player.swimming.paused = this.player.ladder.paused;
          this.player.step(fixedDt, input, this.look.yaw, this.look.viewPitch);
        },
        () => {
          const c = this.player,
            x = c.position.x,
            z = c.position.z;
          c.afterStep();
          if (
            this.input.active &&
            (this.input.down("KeyW") ||
              this.input.down("KeyS") ||
              this.input.down("KeyA") ||
              this.input.down("KeyD")) &&
            this.spawn.ready &&
            !this.flying &&
            !this.mutations.survival.dead &&
            (c.grounded || c.swimming.active)
          )
            this.mutations.progression.travel(
              Math.hypot(c.position.x - x, c.position.z - z),
              c.swimming.active,
              c.sprinting,
              this.physics.world.timestep,
              this.mutations.survival.state.realElapsed,
            );
        },
      );
      const v = this.mutations.survival;
      if (
        !diagnosticsPaused &&
        this.spawn.ready &&
        !v.dead &&
        !this.flying &&
        (this.input.active ||
          this.inventoryUI.isOpen ||
          this.containerUI.isOpen ||
          this.fireUI.isOpen ||
          this.profiling.simulationActive)
      ) {
        const env = this.environment.sample(
          this.feetPosition(),
          this.world.generator,
          v,
          this.player.horizontalSpeed > 0.1,
          this.player.sprinting,
          this.weather.sample(this.player.position.x, this.player.position.z),
        );
        env.headSubmerged = this.water.query(
          this.camera.position.x,
          this.camera.position.y,
          this.camera.position.z,
        ).isInside;
        v.step(Math.max(0, rawDelta), this.underground.environment(env));
        if (!v.dead) {
          this.mutations.crafting.update();
          this.mutations.stations.update();
        }
      }
      if (!this.spawn.ready && this.spawn.trySpawn()) this.finishSpawn();
      if (this.spawn.ready && !this.flying) {
        this.look.follow(this.player, this.physics.alpha, dt);
        if (this.player.swimming.active && !this.mutations.survival.dead)
          this.mutations.playerPosition = this.feetPosition();
        if (this.player.grounded) {
          this.lastGrounded = this.feetPosition();
          if (
            !this.mutations.survival.dead &&
            (this.lastGrounded[1] >
              this.world.generator.waterLevel(
                this.player.position.x,
                this.player.position.z,
              ) +
                0.3 ||
              this.underground.statusAt(...this.lastGrounded) === "ready")
          )
            this.mutations.playerPosition = this.lastGrounded;
        }
        if (
          !this.mutations.survival.dead &&
          this.player.position.y < Math.min(-150, this.config.seaLevel - 100)
        )
          this.mutations.survival.die(
            this.lastGrounded ?? [
              this.spawn.anchor.x,
              this.spawn.anchor.y,
              this.spawn.anchor.z,
            ],
            "Lost to the depths",
          );
      }
      this.interactionElapsed += dt;
      if (this.spawn.ready && this.interactionElapsed >= 0.05) {
        this.interactionElapsed = 0;
        this.interaction.update(this.player.collider);
      }
      if (
        (this.input.consume("KeyE") || this.input.consume("Interact")) &&
        !this.flying &&
        this.spawn.ready &&
        !this.builder.active &&
        !this.mutations.survival.dead
      ) {
        this.interaction.update(this.player.collider);
        this.interaction.interact();
      }
      if (
        this.input.consume(this.input.useKey) &&
        !this.builder.active &&
        !this.flying
      )
        this.useItem();
      this.food.update(dt, this.player.position);
      const wildlifeActive =
        !diagnosticsPaused &&
        this.spawn.ready &&
        !this.flying &&
        !this.mutations.survival.dead &&
        (this.input.active ||
          this.inventoryUI.isOpen ||
          this.containerUI.isOpen ||
          this.fireUI.isOpen ||
          this.builder.active ||
          this.profiling.simulationActive);
      this.animals.update(
        dt,
        wildlifeActive,
        this.input.active &&
          !this.builder.active &&
          !this.mutations.survival.dead,
      );
      this.animalDebug?.update(dt, this.animals);
      this.exploration?.update(dt);
      this.waterDebug?.update(dt, this.world, this.player, this.water);
      if (this.animalMetrics) {
        this.animalMetrics.active = this.animals.active.size;
        this.animalMetrics.aiMilliseconds =
          Math.round(this.animals.averageAI * 100) / 100;
      }
      for (let i = 0; i < 6; i++)
        if (
          this.input.consume(`Digit${i + 1}`) ||
          this.input.consume(`Numpad${i + 1}`)
        )
          this.mutations.selectSlot(i);
      this.builder.update(time / 1000, dt);
      const gatheringEnabled =
        this.input.active &&
        this.spawn.ready &&
        !this.flying &&
        !this.builder.active &&
        !this.mutations.survival.dead &&
        !this.mutations.survival.useRemaining &&
        this.interaction.current?.kind !== "food";
      this.gathering.update(
        time / 1000,
        dt,
        false,
        gatheringEnabled,
        this.player.collider,
      );
      this.gatheringHUD.update(dt, this.gathering, gatheringEnabled);
      this.inventoryUI.update(dt);
      this.skillsUI.update();
      this.stationEffects.update(dt, time / 1000, this.player.position);
      this.containerUI.update(dt);
      this.fireUI.update(dt);
      this.needsUI.update(dt);
      if (this.fireUI.isOpen) {
        const p = this.mutations.buildings.get(this.fireUI.id);
        if (
          !p ||
          Math.hypot(
            p.position[0] - this.player.position.x,
            p.position[1] - this.player.position.y,
            p.position[2] - this.player.position.z,
          ) > 6
        )
          this.closeFire();
      }
      if (this.containerUI.isOpen) {
        const p = this.mutations.buildings.get(this.containerUI.containerId);
        if (
          !p ||
          Math.hypot(
            p.position[0] - this.player.position.x,
            p.position[1] - this.player.position.y,
            p.position[2] - this.player.position.z,
          ) > 6
        )
          this.closeContainer();
      }
      this.combat.render(dt, gatheringEnabled, this.physics.alpha);

      const underwater = this.waterPresentation.update(
        this.camera,
        this.player,
        this.water,
      );
      this.animals.audio.setUnderwater(underwater);
      this.weather.renderer.underground =
        this.world.underground > 0 || underwater;
      this.heldItems.fishingReel =
        this.fishing.service.phase === "reeling" && this.input.down("Mouse0");
      this.heldItems.fishingCharge =
        this.fishing.service.phase === "charging"
          ? this.fishing.service.charge
          : 0;
      this.fishing.rodTip = this.heldItems.fishingTip;
      this.heldItems.update(
        dt,
        this.player.horizontalSpeed,
        gatheringEnabled,
        this.combat.animation.state,
      );
      this.fishing.render(time / 1000, gatheringEnabled);
      this.physicsDebug.update(dt);
      this.quality.update(rawDelta, this.spawn.ready && this.input.active);
      profiler.end(updateZone);
      this.renderPreparation.update();
      this.world.streaming.report();
      this.profiling.beforeRender();
      this.renderer.info.reset();
      const renderZone = profiler.begin("render.submit");
      try {
        this.renderer.render(this.scene, this.camera);
      } finally {
        profiler.end(renderZone);
        this.profiling.afterRender();
      }
      if (
        !this.startup.ready &&
        this.startup.afterRender(
          this.world,
          this.renderPreparation,
          this.renderer,
          this.camera.position,
          this.spawn.ready,
          rawDelta * 1000,
          performance.now() - frameStarted,
        )
      )
        this.finishLoading();
      this.hud.update(
        rawDelta,
        this.camera,
        this.renderer,
        this.world,
        this.controls,
        this.metrics,
      );
      if (this.renderPreparation.pending && !this.world.chunks.queued)
        this.view.setStreamStatus(
          `Preparing vegetation · ${this.renderPreparation.pending} batches`,
        );
      this.survivalHUD.update(
        dt,
        this.player,
        this.physics,
        this.interaction,
        this.flying,
        this.config.chunkSize,
      );
      if (this.world.chunks.lastError && !this.startup.ready)
        this.fail(new Error(this.world.chunks.lastError));
    } finally {
      this.profiling.endFrame(rawDelta * 1000);
    }
  }
  private feetPosition(): Vec3 {
    return [
      this.player.position.x,
      this.player.position.y - this.player.height / 2,
      this.player.position.z,
    ];
  }
  private useItem(slot = 30 + this.mutations.selectedSlot): void {
    if (
      !this.spawn.ready ||
      this.mutations.survival.dead ||
      !this.mutations.ready ||
      this.mutations.lastError ||
      this.flying ||
      this.builder.active
    )
      return;
    const v = this.mutations.survival;
    if (v.useRemaining) return;
    const water = this.world.generator.waterProximity(
      this.player.position.x,
      this.player.position.z,
    );
    if (
      v.fillWater(
        slot,
        water.distance < 2.5 && this.feetPosition()[1] < water.level + 1.5,
      )
    ) {
      this.survivalHUD.message(
        "Flask filled with dirty water. Boil before drinking.",
      );
      return;
    }
    if (!v.use(slot))
      this.survivalHUD.message("Select food or water to use it.");
    else {
      this.survivalHUD.message("Using supplies…");
      if (this.inventoryUI.isOpen) this.inventoryUI.message("Using supplies…");
    }
  }
  private closeFire(): void {
    this.fireUI.hide();
    if (!this.mutations.survival.dead) this.input.resumeAfterOverlay();
  }
  private onDeath(): void {
    this.uiController.closePanel();
    this.combat?.reset();
    this.animals?.playerDied();
    this.builder.exit();
    this.input.release();
    this.input.suspended = true;
    this.player.setEnabled(false);
    this.gathering.clear();
    this.interaction.current = null;
    this.controls.stop();
    if (this.inventoryUI.isOpen) this.inventoryUI.hide(true);
    if (this.containerUI.isOpen) this.containerUI.hide(true);
    this.fireUI.hide();
    this.needsUI?.update(1);
    this.view.hideSettings();
  }
  private fail(error: unknown): void {
    if (this.failed) return;
    this.failed = true;
    this.uiController.closePanel();
    console.error(error);
    this.input?.release();
    this.setLoading(
      true,
      "Unable to prepare the world",
      `${String(error)}. Adjust generation settings or reload with another seed.`,
    );
    // Settings remain reachable to recover from an unsupported world configuration.
    this.view.setRecoverableError(true);
  }
  dispose(): void {
    this.startup.dispose();
    if (this.disposed) return;
    this.disposed = true;
    this.worldRevision++;
    this.aborted.abort();
    this.renderer?.setAnimationLoop(null);
    this.renderPreparation?.dispose();
    this.profiling?.dispose();
    this.input?.dispose();
    this.panel?.dispose();
    this.gatheringHUD?.dispose();
    this.gathering?.clear();
    this.effects?.dispose();
    this.inventoryUI?.dispose();
    this.skillsUI?.dispose();

    this.testTools?.dispose();
    this.heldItems?.dispose();
    this.fishing?.dispose();
    this.waterPresentation?.dispose();
    this.waterDebug?.dispose();
    this.builder?.dispose();
    this.combat?.dispose();
    this.stationEffects?.dispose();
    this.underground?.dispose();
    this.weather?.dispose();
    this.animals?.dispose();
    this.animalDebug?.dispose();
    this.exploration?.dispose();
    this.containerUI?.dispose();
    this.fireUI?.dispose();
    this.needsUI?.dispose();
    this.food?.clear();
    this.buildings?.dispose();
    this.beacon?.dispose(this.physics, this.interaction);
    this.world?.dispose();
    this.terrainPhysics?.dispose();
    this.player?.dispose();
    this.physicsDebug?.dispose();
    this.physics?.dispose();
    this.renderer?.dispose();
    this.mutations?.dispose();
  }
}

export type EngineSettingsContext = ReturnType<Engine["settingsContext"]>;
