import * as THREE from "three/webgpu";
import { ProgressionUI } from "../progression/ProgressionUI";
import { TestToolsSettings } from "../debug/TestToolsSettings";
import { applyAttributes } from "../progression/CharacterAttributes";
import { createRenderer } from "../core/Renderer";
import {
  restoreGraphicsPreferences,
  saveGraphicsPreferences,
} from "../core/AdaptiveResolution";
import { InputManager } from "../core/InputManager";
import { WorldLoadingScreen } from "../ui/WorldLoadingScreen";
import { FirstPersonCameraController } from "../player/FirstPersonCameraController";
import { PhysicsWorld } from "../physics/PhysicsWorld";
import { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
import { PlayerController } from "../player/PlayerController";
import { World } from "../world/World";
import { ClientPrediction } from "./ClientPrediction";
import { RemotePlayers } from "./RemotePlayers";
import type { MultiplayerSession } from "./MultiplayerSession";
import type { SelfState, MoveInput } from "./Protocol";
import { RemoteProjection } from "./RemoteProjection";
import { InventoryUI } from "../ui/InventoryUI";
import { ContainerUI } from "../ui/ContainerUI";
import { SurvivalUI } from "../survival/SurvivalUI";
import { CampfireUI } from "../survival/CampfireUI";
import { BuildingWorld } from "../building/BuildingWorld";
import { BuildingController } from "../building/BuildingController";
import { InteractionSystem } from "../interaction/InteractionSystem";
import { EquipmentService } from "../equipment/EquipmentService";
import { HeldItemRenderer } from "../equipment/HeldItemRenderer";
import { PLAYER_QUERY } from "../physics/PhysicsWorld";
import RAPIER from "@dimforge/rapier3d-compat";
import { ResourceTargeting } from "../resources/ResourceTargeting";
import { RemoteWildlife } from "./RemoteWildlife";
import { WeatherRenderer } from "../weather/WeatherRenderer";
import { AnimalAudio } from "../wildlife/AnimalAudio";
import { emptyWeatherOverride } from "../weather/WeatherState";
import { WaterPresentation } from "../water/WaterPresentation";
import { animalCarcassId } from "../wildlife/WildlifeService";
import { networkDiagnostics, networkReport } from "./NetworkDiagnostics";
import { WaterVolumeSystem } from "../water/WaterVolumeSystem";
import { buildingRegistry } from "../building/BuildingRegistry";
import { RenderPreparation } from "../core/RenderPreparation";
import { RemoteProjectiles } from "./RemoteProjectiles";
import { MultiplayerFeedback } from "./MultiplayerFeedback";
export class MultiplayerGame {
  private startup = new WorldLoadingScreen();
  private skills!: ProgressionUI;
  private testTools!: TestToolsSettings;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(
    62,
    innerWidth / innerHeight,
    0.06,
    24000,
  );
  private renderer!: THREE.WebGPURenderer;
  private world!: World;
  private physics!: PhysicsWorld;
  private terrain!: TerrainPhysicsManager;
  private player!: PlayerController;
  private input!: InputManager;
  private look!: FirstPersonCameraController;
  private prediction!: ClientPrediction;
  private remotes!: RemotePlayers;
  private projectiles!: RemoteProjectiles;
  private projection!: RemoteProjection;
  private inventory!: InventoryUI;
  private containers!: ContainerUI;
  private needs!: SurvivalUI;
  private fire!: CampfireUI;
  private buildings!: BuildingWorld;
  private builder!: BuildingController;
  private interaction!: InteractionSystem;
  private held!: HeldItemRenderer;
  private targeting!: ResourceTargeting;
  private animals!: RemoteWildlife;
  private weather!: WeatherRenderer;
  private audio!: AnimalAudio;
  private underwater!: WaterPresentation;
  private preparation!: RenderPreparation;
  private rendering = false;
  private graphicsMetrics = document.createElement("p");
  private lastDraws = 0;
  private lastTriangles = 0;
  private fpsElapsed = 0;
  private fpsFrames = 0;
  private recentFPS = 0;
  private weatherOverride = emptyWeatherOverride();
  private fishingHeld = false;
  private fishingLine = new THREE.Line(
    new THREE.BufferGeometry(),
    new THREE.LineBasicNodeMaterial({ color: "#e7e7cd" }),
  );
  private bobber = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 6, 4),
    new THREE.MeshStandardNodeMaterial({ color: "#ed975c" }),
  );
  private nextHit = 0;
  private feedback!: MultiplayerFeedback;
  private abort = new AbortController();
  private seq = 0;
  private previous = 0;
  private accumulator = 0;
  private ready = false;
  private self?: SelfState;
  private hud = document.createElement("section");
  private message = document.createElement("p");
  private metrics = document.createElement("pre");
  private receivedAt = 0;
  private hudAt = 0;
  constructor(readonly session: MultiplayerSession) {}
  async start(): Promise<void> {
    const welcome = this.session.welcome!;
    this.renderer = await createRenderer(
      document.querySelector<HTMLCanvasElement>("#world")!,
    );
    this.physics = await PhysicsWorld.create();
    const graphics = {
      ...welcome.config,
      renderDistance: 16,
      detailDistance: 2,
      simulationDistance: 160,
      objectDetail: 1,
    };
    restoreGraphicsPreferences(graphics);
    this.world = new World(this.scene, graphics);
    this.projection = new RemoteProjection(this.session);
    await this.projection.start(welcome.config);
    const store = this.projection.store;
    this.world.chunks.isResourceRemoved = (id) => store.isRemoved(id);
    this.terrain = new TerrainPhysicsManager(
      this.physics,
      welcome.config,
      (id) => store.isRemoved(id),
      { activationBudgetMs: 1, streamingBudget: this.world.streaming },
    );
    this.world.chunks.onAdded = (key, data, x, z) =>
      this.terrain.add(key, data, x, z);
    this.world.chunks.onRemoved = (key) => {
      this.feedback?.dropChunk(key);
      this.terrain.remove(key);
    };
    this.player = new PlayerController(this.physics, this.terrain);
    this.player.swimming.water = new WaterVolumeSystem(
      () => this.world.generator,
    );
    this.input = new InputManager(this.renderer.domElement);
    this.input.canEnter = () =>
      this.startup.ready && this.ready && this.session.state === "Connected";
    this.look = new FirstPersonCameraController(this.camera, this.input);
    this.prediction = new ClientPrediction(
      this.player,
      this.physics,
      welcome.tickRate,
    );
    this.prediction.restoreClimbing = (s) => {
      const piece = s.ladderId ? store.buildings.get(s.ladderId) : undefined;
      const definition = piece
        ? buildingRegistry.get(piece.type)?.climb
        : undefined;
      this.player.ladder.restore(
        piece && definition
          ? { id: piece.id, origin: piece.position, yaw: piece.yaw, definition }
          : null,
        s.ladderPhase,
        s.ladderCooldown,
      );
    };
    this.player.ladder.isValid = (id) => !!store.buildings.get(id);
    this.player.ladder.nearby = () =>
      this.buildings.physics.nearbyLadders(
        this.player.position.x,
        this.player.position.z,
      );
    this.player.ladder.isTargetCollider = (id, handle) =>
      this.buildings.physics.colliderOwners.get(handle) === id;
    this.preparation = new RenderPreparation(
      this.renderer,
      this.scene,
      this.camera,
      true,
      this.world.streaming,
    );
    this.preparation.isStartupRelevant = (mesh) =>
      !this.startup.ready && this.world.chunks.isStartupMesh(mesh);
    this.world.chunks.supersedeDecoration = (mesh) =>
      this.preparation.supersede(mesh);
    this.world.chunks.prepareDecorations = (root) =>
      this.preparation.enqueue(root);
    this.remotes = new RemotePlayers(
      this.scene,
      welcome.playerId,
      welcome.tickRate,
      welcome.interpolationMs ?? 120,
    );
    networkDiagnostics.interpolation = welcome.interpolationMs ?? 120;
    this.projectiles = new RemoteProjectiles(this.scene);
    this.interaction = new InteractionSystem(this.physics, this.camera);
    this.buildings = new BuildingWorld(
      store.buildings,
      this.physics,
      this.scene,
      this.interaction,
    );
    this.builder = new BuildingController(
      store.buildings,
      this.buildings,
      this.camera,
      this.input,
      this.player,
      this.terrain,
      (x, z) => this.world.generator.waterLevel(x, z),
    );
    this.inventory = new InventoryUI(store, () => this.closeOverlays());
    this.skills = new ProgressionUI(
      store,
      () => this.closeOverlays(),
      () => this.input.onToggleSkills(),
      true,
    );
    this.input.onToggleSkills = () => {
      if (this.skills.isOpen) {
        this.closeOverlays();
        return;
      }
      if (!this.ready || store.survival.dead) return;
      if (this.inventory.isOpen && !this.inventory.hide()) return;
      if (this.containers.isOpen && !this.containers.hide()) return;
      this.fire.hide();
      this.builder.exit();
      this.input.release();
      this.input.suspended = true;
      this.skills.show();
    };
    this.containers = new ContainerUI(store, () => this.closeOverlays());
    this.fire = new CampfireUI(store, () => this.closeOverlays());
    this.needs = new SurvivalUI(store, () => {
      void this.session.command({ type: "respawn" });
    });
    this.held = new HeldItemRenderer(
      new EquipmentService(store),
      this.camera,
      this.scene,
    );
    this.targeting = new ResourceTargeting(
      this.camera,
      this.physics,
      this.terrain,
      this.world.chunks.chunks,
      () => welcome.config.chunkSize,
    );
    this.animals = new RemoteWildlife(
      this.scene,
      this.physics,
      welcome.tickRate,
      welcome.interpolationMs ?? 120,
    );
    this.audio = new AnimalAudio();
    this.feedback = new MultiplayerFeedback({
      scene: this.scene,
      camera: this.camera,
      physics: this.physics,
      player: this.player,
      look: this.look,
      world: this.world,
      store,
      animals: this.animals,
      audio: this.audio,
      session: this.session,
      targeting: this.targeting,
      buildings: this.buildings,
      terrain: this.terrain,
    });
    store.weather.bindClimate((x, z) => {
      const t = this.world.generator.surface(x, z),
        c = this.world.generator.biomes.sample(x, z, t.height, t.slope);
      return {
        temperature: (c.temperature ?? 0.5) * 48 - 8,
        moisture: c.moisture ?? 0.5,
      };
    });
    this.weather = new WeatherRenderer(
      this.world,
      this.camera,
      this.physics,
      store.buildings,
      this.audio,
    );
    this.weather.reset(store.weather);
    this.underwater = new WaterPresentation(this.world.fog);
    this.scene.add(this.fishingLine, this.bobber);
    this.inventory.onUse = (slot) => {
      void this.session.command({ type: "use", slot });
    };
    this.builder.onMessage = (text) => {
      store.notice = text;
    };
    this.input.onToggleInventory = () => {
      this.skills.hide();
      if (this.inventory.isOpen) {
        this.closeOverlays();
        return;
      }
      this.builder.exit();
      this.input.release();
      this.input.suspended = true;
      this.inventory.show();
    };
    document
      .querySelector("#open-inventory")
      ?.addEventListener("click", () => this.input.onToggleInventory(), {
        signal: this.abort.signal,
      });
    this.input.onCloseInventory = () => {
      if (
        this.skills.isOpen ||
        this.inventory.isOpen ||
        this.containers.isOpen ||
        this.fire.isOpen
      ) {
        this.closeOverlays();
        return true;
      }
      if (this.builder.active) {
        this.builder.exit();
        return true;
      }
      return false;
    };
    this.input.onToggleBuilding = () => {
      if (!store.survival.dead) {
        if (this.builder.active) this.builder.exit();
        else this.builder.enter();
      }
    };
    this.buildings.physics.onInteract = (id) => {
      const p = store.buildings.get(id);
      if (!p) return;
      if (p.arrowPickup) {
        void this.session.command({
          type: "quickContainer",
          target: id,
          from: "container",
          source: 0,
        });
        return;
      }
      if (p.type === "campfire" || p.container) {
        this.input.release();
        this.input.suspended = true;
        if (p.type === "campfire") this.fire.show(id);
        else this.containers.show(id);
      } else {
        void this.session.command({ type: "toggle", target: id });
      }
    };
    this.session.onNearby = (w) => {
      this.projection.nearby(w);
      if (this.session.weatherIntensity !== undefined)
        store.weather.settings.intensity = this.session.weatherIntensity;
      for (const m of w.mutations)
        if (m.removed) {
          this.world.chunks.chunks
            .get(`${m.chunkX},${m.chunkZ}`)
            ?.hideResource(m.id);
          this.terrain.removeResource(m.id);
        }
    };
    this.session.onAnimalCatalog = (animals) => {
      this.animals.snapshot(animals);
      store.wildlife.records.clear();
      for (const [id, animal] of this.animals.active)
        store.wildlife.records.set(id, animal.ai.record);
    };
    if (this.session.nearby) this.session.onNearby(this.session.nearby);
    if (this.session.nearby)
      this.session.onAnimalCatalog(this.session.nearby.animals);
    this.self = this.session.self;
    if (this.self)
      this.camera.position.set(this.self.x, this.self.y + 1, this.self.z);
    this.session.onSelf = (s) => {
      applyAttributes(this.player.stats, store.attributes);
      this.self = s;
      this.receivedAt = performance.now();
      if (this.ready && this.session.state === "Connected") {
        this.player.setEnabled(s.health > 0);
        this.prediction.reconcile(s);
        this.player.stats.oxygen = this.projection.store.survival.stats.oxygen;
        if (s.health <= 0) {
          this.skills.hide();
          this.input.release();
          this.builder.exit();
        }
      }
    };
    this.session.onSnapshot = (s) => {
      this.remotes.snapshot(s);
      this.animals.motion(s);
      this.projectiles.snapshot(s);
    };
    this.session.onStatus = (state) => {
      this.message.textContent = state;
      if (state !== "Connected") {
        this.input.release();
        this.prediction.reset();
      } else {
        this.seq = this.self?.seq ?? this.seq;
        this.prediction.reset();
        this.remotes.reset();
        this.animals.resetInterpolation();
      }
      recover.hidden = state !== "Disconnected";
    };
    this.testTools = new TestToolsSettings(
      store,
      {
        available: () => !!this.session.welcome?.testToolsAvailable,
        authorized: () =>
          this.session.state === "Connected" && this.projection.testAuthorized,
        authenticate: async (key) => {
          const result = await this.session.authenticateTestTools(key);
          this.projection.testAuthorized = result.ok;
          return result;
        },
        grant: (item, quantity) =>
          this.session.command({ type: "testGrant", item, quantity }),
        setFreeBuild: (enabled) =>
          this.session.command({ type: "testFreeBuild", enabled }),
      },
      () => {
        if (this.inventory.isOpen && !this.inventory.hide()) return false;
        if (this.containers.isOpen && !this.containers.hide()) return false;
        this.skills.hide();
        this.fire.hide();
        this.builder.exit();
        this.input.release();
        this.input.suspended = true;
        this.input.externalOverlay = true;
        return true;
      },
      () => {
        this.input.externalOverlay = false;
        this.input.resumeAfterOverlay();
      },
    );
    document.body.classList.add(
      "multiplayer-game",
      "exploring",
      "stage-three",
      "stage-six",
      "production-game",
    );
    this.startup.begin();
    this.world.chunks.startupLoading = true;
    this.hud.className = "multiplayer-hud";
    const enter = document.createElement("button");
    enter.textContent = "Enter shared world";
    enter.onclick = () => this.input.lock();
    const disconnect = document.createElement("button");
    disconnect.textContent = "Disconnect";
    disconnect.onclick = () => {
      void this.session.disconnect().finally(() => location.reload());
    };
    const recover = document.createElement("button");
    recover.textContent = "Rejoin saved character";
    recover.hidden = true;
    recover.onclick = () => location.reload();
    const network = document.createElement("button");
    const settings = document.createElement("button");
    const graphicsPanel = document.createElement("details");
    graphicsPanel.innerHTML = "<summary>Graphics / view distance</summary>";
    for (const [key, label, min, max, step] of [
      ["renderDistance", "Landscape distance (chunks)", 2, 64, 1],
      ["detailDistance", "Detailed terrain (chunks)", 2, 6, 1],
      ["simulationDistance", "Local physics distance (m)", 96, 256, 16],
      ["objectDetail", "Object detail reach", 0.5, 1.5, 0.1],
    ] as const) {
      const row = document.createElement("label"),
        field = document.createElement("input");
      row.textContent = label;
      field.type = "number";
      field.min = String(min);
      field.max = String(max);
      field.step = String(step);
      field.value = String(graphics[key] ?? min);
      field.onchange = () => {
        const value = Number(field.value);
        if (!Number.isFinite(value)) return;
        graphics[key] = Math.max(min, Math.min(max, value));
        this.world.applyAppearance();
        saveGraphicsPreferences(graphics);
      };
      row.append(field);
      graphicsPanel.append(row);
    }
    this.hud.append(graphicsPanel);
    for (const [key, label] of [
      ["enabled", "Distant forests"],
      ["adaptive", "Adaptive forest quality"],
    ] as const) {
      const row = document.createElement("label"),
        field = document.createElement("input");
      row.textContent = label;
      field.type = "checkbox";
      field.checked = this.world.distant.vegetation[key];
      field.onchange = () => {
        this.world.distant.vegetation[key] = field.checked;
      };
      row.append(field);
      graphicsPanel.append(row);
    }
    graphicsPanel.append(this.graphicsMetrics);
    settings.textContent = "Settings / Test tools";
    settings.onclick = () => this.testTools.show();
    network.textContent = "Network";
    network.onclick = () => {
      this.metrics.hidden = !this.metrics.hidden;
    };
    addEventListener(
      "keydown",
      (e) => {
        if (e.code === "F8") {
          e.preventDefault();
          network.click();
        }
      },
      { signal: this.abort.signal },
    );
    this.metrics.hidden = true;
    if (import.meta.env.DEV) {
      const controls = document.createElement("details"),
        summary = document.createElement("summary");
      summary.textContent = "Network simulation (development)";
      controls.append(summary);
      for (const [key, label, max] of [
        ["latencyMs", "One-way message delay (ms)", 1000],
        ["jitterMs", "Message jitter (ms)", 500],
        ["inputLossPercent", "Input omission (%)", 50],
      ] as const) {
        const row = document.createElement("label"),
          input = document.createElement("input");
        row.textContent = label;
        input.type = "number";
        input.min = "0";
        input.max = String(max);
        input.value = "0";
        input.onchange = () => {
          this.session.simulation[key] = Math.max(
            0,
            Math.min(max, Number(input.value) || 0),
          );
        };
        row.append(input);
        controls.append(row);
      }
      const drop = document.createElement("button");
      drop.textContent = "Simulate disconnect / reconnect";
      drop.onclick = () =>
        this.session.room?.connection.close(4010, "Development reconnect test");
      controls.append(drop);
      const resync = document.createElement("button");
      resync.textContent = "Resync nearby world";
      resync.onclick = () => this.session.room?.send("resync");
      controls.append(resync);
      this.hud.append(controls);
    }
    this.hud.append(
      settings,
      enter,
      network,
      disconnect,
      recover,
      this.message,
      this.metrics,
    );
    document.body.append(this.hud);
    addEventListener(
      "resize",
      () => {
        this.camera.aspect = innerWidth / innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(innerWidth, innerHeight);
      },
      { signal: this.abort.signal },
    );
    addEventListener(
      "pagehide",
      () => {
        void this.session.disconnect();
      },
      { signal: this.abort.signal },
    );
    await this.feedback.warm(this.renderer);
    this.renderer.setAnimationLoop((time) => this.frame(time));
  }
  private closeOverlays(): void {
    this.skills.hide();
    this.inventory.hide();
    this.containers.hide();
    this.fire.hide();
    this.input.resumeAfterOverlay();
  }
  private frame(time: number): void {
    const frameStarted = performance.now();
    const dt = Math.min(0.1, this.previous ? (time - this.previous) / 1000 : 0);
    this.previous = time;
    this.look.look(dt);
    if (
      !this.ready &&
      this.self &&
      this.terrain.hasSupport(this.self.x, this.self.z)
    ) {
      this.player.teleport(this.self.x, this.self.y - 0.9, this.self.z);
      this.prediction.reconcile(this.self);
      this.seq = this.self.seq;
      this.ready = true;
    }
    const at = this.ready ? this.player.position : this.camera.position;
    this.terrain.setLocalSimulationDistance(
      this.world.config.simulationDistance ?? 160,
    );
    this.world.streaming.beginFrame();
    this.terrain.update(at);
    this.world.update(this.camera, this.projection.store.survival.hour, true);
    if (this.ready && this.session.state === "Connected") {
      this.accumulator += dt;
      let steps = 0;
      const step = 1 / this.session.welcome!.tickRate;
      while (this.accumulator >= step && steps++ < 4) {
        const reading = this.input.active
          ? PlayerController.readInput(this.input)
          : {
              x: 0,
              z: 0,
              jump: false,
              crouch: false,
              sprint: false,
              ascend: false,
              dive: false,
            };
        const command: MoveInput = {
          ...reading,
          ascend: !!reading.ascend,
          dive: !!reading.dive,
          reel: this.input.active && this.input.down("Mouse0"),
          yaw: this.look.yaw,
          pitch: this.look.viewPitch,
          seq: this.seq + 1,
        };
        if (this.prediction.predict(command)) {
          this.seq++;
          this.session.input(command);
        }
        this.accumulator -= step;
      }
      if (this.accumulator > step * 4) this.accumulator = 0;
      this.look.follow(this.player, 1, dt);
      this.prediction.smooth(dt);
      this.camera.position.x += this.prediction.offset.x;
      this.camera.position.y += this.prediction.offset.y;
      this.camera.position.z += this.prediction.offset.z;
    }
    this.remotes.update(time);
    this.projectiles.update(dt);
    this.animals.update(dt, this.camera.position);
    const store = this.projection.store;
    Object.assign(networkDiagnostics, {
      entities:
        (this.session.room?.state.players.size ?? 0) +
        this.animals.active.size +
        (this.session.room?.state.projectiles.size ?? 0),
      predictionError: this.prediction.error,
      reconciliations: this.prediction.reconciliations,
      tickMs: this.session.serverMetrics.tickMs ?? 0,
      overruns: this.session.serverMetrics.overruns ?? 0,
      pendingInputs: this.prediction.pending.length,
      replayedInputs: this.prediction.replayed,
      interpolationSamples: this.remotes.buffered + this.animals.buffered,
      interpolationCorrections:
        this.remotes.corrections + this.animals.corrections,
      snapshotAge: networkDiagnostics.lastSnapshotAt
        ? time - networkDiagnostics.lastSnapshotAt
        : 0,
    });
    this.buildings.update(
      this.camera.position,
      this.player.position,
      this.world.config.chunkSize * (this.world.config.detailDistance ?? 2),
      time / 1000,
      dt,
    );
    this.inventory.update(dt);
    this.skills.update();
    this.containers.update(dt);
    this.fire.update(dt);
    this.needs.update(dt);
    for (let i = 0; i < 6; i++) {
      if (this.input.consume(`Digit${i + 1}`))
        void this.session.command({ type: "select", slot: i });
    }
    this.feedback.update(
      time,
      dt,
      this.ready &&
        !store.survival.dead &&
        !this.input.suspended &&
        !this.builder.active &&
        this.session.state === "Connected",
    );
    if (this.input.active && this.ready && !store.survival.dead) {
      this.builder.update(time / 1000, dt);
      this.interaction.update(this.player.collider);
      if (
        this.input.consume(this.input.useKey) ||
        this.input.consume("Interact")
      ) {
        if (this.interaction.current) this.interaction.interact();
        else {
          const direction = new THREE.Vector3();
          this.camera.getWorldDirection(direction);
          const id = this.animals.target(this.camera.position, direction, 3),
            a = id ? this.animals.active.get(id) : undefined;
          if (a?.ai.record.dead)
            void this.session.command({
              type: "carcass",
              target: a.ai.record.id,
              carcass: animalCarcassId(a.ai.record),
            });
        }
      }
      const isRod = store.inventory
        .get(30 + store.selectedSlot)
        ?.itemId.includes("fishing-rod");
      const mouse = this.input.down("Mouse0"),
        pressed = this.input.consume("Mouse0"),
        phase = this.session.nearby?.fishing.phase;
      if (isRod && !this.builder.active) {
        if (mouse && !this.fishingHeld && phase === "idle")
          void this.session.command({ type: "fish", operation: "start" });
        if (!mouse && this.fishingHeld && phase === "charging")
          void this.session.command({ type: "fish", operation: "cast" });
      }
      this.fishingHeld = mouse;
      if (
        !isRod &&
        !this.builder.active &&
        (mouse || pressed) &&
        time >= this.nextHit
      ) {
        this.nextHit =
          time + this.feedback.attack() + 1000 / this.session.welcome!.tickRate;
        this.held.swing();
      }
    }
    this.held.update(
      dt,
      this.player.horizontalSpeed,
      !store.survival.dead && !this.builder.active,
    );
    if (this.session.state === "Connected") {
      store.weather.time += dt;
      store.survival.state.elapsed += dt * 36;
    }
    const hour = store.survival.hour;
    this.weather.update(
      dt,
      store.weather.sample(this.camera.position.x, this.camera.position.z),
      store.weather,
      store.weather.time,
      this.weatherOverride,
      this.input.active,
      store.survival.sheltered,
      hour,
    );
    this.underwater.update(
      this.camera,
      this.player,
      this.player.swimming.water!,
    );
    const fish = this.session.nearby?.fishing;
    this.bobber.visible = this.fishingLine.visible =
      !!fish?.point && fish.phase !== "idle";
    if (fish?.point && this.bobber.visible) {
      this.bobber.position.set(...fish.point);
      this.fishingLine.geometry.setFromPoints([
        this.held.fishingTip,
        this.bobber.position,
      ]);
    }
    if (time >= this.hudAt) {
      this.hudAt = time + 100;
      this.graphicsMetrics.textContent = `${this.recentFPS} FPS · ${this.lastDraws} draws · ${this.lastTriangles} triangles · ${this.world.chunks.loadedCount} chunks + ${this.world.distant.patches.size} horizon · gen ${this.world.chunks.generationMs.toFixed(1)} / ${this.world.distant.generationMs.toFixed(1)} ms`;
      document
        .querySelector("#health-bar")
        ?.setAttribute(
          "style",
          `width:${(100 * store.survival.stats.health) / store.survival.stats.config.maxHealth}%`,
        );
      document
        .querySelector("#health-bar")
        ?.parentElement?.setAttribute(
          "aria-valuenow",
          String(Math.round(store.survival.stats.health)),
        );
      const hp = document.querySelector("#health-value");
      if (hp) hp.textContent = String(Math.round(store.survival.stats.health));
      const stamina = document.querySelector("#stamina-bar");
      if (stamina)
        (stamina as HTMLElement).style.width =
          `${(100 * this.player.stats.stamina) / this.player.stats.config.maxStamina}%`;
      const staminaValue = document.querySelector("#stamina-value");
      if (staminaValue)
        staminaValue.textContent = String(
          Math.round(this.player.stats.stamina),
        );
      const movement = document.querySelector("#movement-state");
      if (movement) movement.textContent = this.player.state;
      this.message.textContent = this.ready
        ? `${this.session.state} · ${this.session.room?.state.players.size ?? 0} nearby players · ${this.player.state} · TAB pack · B build · ${fish && fish.phase !== "idle" ? `${fish.message} ${Math.round(fish.progress * 100)}%` : (this.interaction.current?.prompt ?? store.notice)}`
        : "Loading collision terrain…";
      this.message.textContent += ` · ${this.world.chunks.loadedCount} chunks + ${this.world.distant.patches.size} landscape · ${this.world.config.renderDistance * this.world.config.chunkSize} m`;
      if (!this.metrics.hidden) this.metrics.textContent = networkReport();
    }
    this.preparation.update();
    this.world.streaming.report();
    this.fpsElapsed += dt;
    this.fpsFrames++;
    if (this.fpsElapsed >= 0.5) {
      this.recentFPS = Math.round(this.fpsFrames / this.fpsElapsed);
      this.fpsFrames = 0;
      this.fpsElapsed = 0;
    }
    if (!this.rendering) {
      this.rendering = true;
      this.renderer.info.reset();
      void this.renderer
        .renderAsync(this.scene, this.camera)
        .then(() => {
          this.startup.afterRender(
            this.world,
            this.preparation,
            this.renderer,
            this.camera.position,
            this.ready && this.session.state === "Connected",
            dt * 1000,
            performance.now() - frameStarted,
          );
        })
        .catch((error) => {
          this.input.release();
          this.startup.fail(
            `Rendering error: ${String(error)}. Reload to retry.`,
          );
          this.message.textContent = `Rendering error: ${String(error)}`;
        })
        .finally(() => {
          this.lastDraws = this.renderer.info.render.drawCalls;
          this.lastTriangles = this.renderer.info.render.triangles;
          this.rendering = false;
        });
    }
  }
  dispose(): void {
    this.startup.dispose();
    this.skills?.dispose();
    this.testTools?.dispose();
    this.abort.abort();
    this.renderer?.setAnimationLoop(null);
    this.input?.dispose();
    this.remotes?.dispose();
    this.preparation?.dispose();
    this.projectiles?.dispose();
    this.feedback?.dispose();
    this.builder?.dispose();
    this.buildings?.dispose();
    this.inventory?.dispose();
    this.containers?.dispose();
    this.fire?.dispose();
    this.needs?.dispose();
    this.held?.dispose();
    this.projection?.dispose();
    this.animals?.dispose();
    this.weather?.dispose();
    this.audio?.dispose();
    this.underwater?.dispose();
    this.fishingLine.geometry.dispose();
    this.fishingLine.material.dispose();
    this.bobber.geometry.dispose();
    this.bobber.material.dispose();
    this.player?.dispose();
    this.terrain?.dispose();
    this.world?.dispose();
    this.physics?.dispose();
    this.renderer?.dispose();
    this.hud.remove();
    document.body.classList.remove(
      "multiplayer-game",
      "exploring",
      "stage-three",
      "stage-six",
      "production-game",
    );
  }
}
