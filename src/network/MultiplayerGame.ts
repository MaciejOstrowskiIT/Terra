import { VehicleController } from "../vehicles/VehicleController";
import { VehicleWorld } from "../vehicles/VehicleWorld";
import * as THREE from "three/webgpu";
import { FootstepAudio } from "../player/FootstepAudio";
import { BuildingController } from "../building/BuildingController";
import { buildingRegistry } from "../building/BuildingRegistry";
import { BuildingWorld } from "../building/BuildingWorld";
import { restoreGraphicsPreferences } from "../core/AdaptiveResolution";
import { InputManager } from "../core/InputManager";
import { RenderPreparation } from "../core/RenderPreparation";
import { createRenderer } from "../core/Renderer";
import { EquipmentService } from "../equipment/EquipmentService";
import { HeldItemRenderer } from "../equipment/HeldItemRenderer";
import { InteractionSystem } from "../interaction/InteractionSystem";
import { PhysicsWorld } from "../physics/PhysicsWorld";
import { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
import { FirstPersonCameraController } from "../player/FirstPersonCameraController";
import { PlayerController } from "../player/PlayerController";
import { applyAttributes } from "../progression/CharacterAttributes";
import { ResourceTargeting } from "../resources/ResourceTargeting";
import { MultiplayerUICoordinator } from "../ui/MultiplayerUICoordinator";
import { WaterPresentation } from "../water/WaterPresentation";
import { WaterVolumeSystem } from "../water/WaterVolumeSystem";
import { WeatherRenderer } from "../weather/WeatherRenderer";
import { emptyWeatherOverride } from "../weather/WeatherState";
import { AnimalAudio } from "../wildlife/AnimalAudio";
import { animalCarcassId } from "../wildlife/WildlifeService";
import { World } from "../world/World";
import { ClientPrediction } from "./ClientPrediction";
import { MultiplayerFeedback } from "./MultiplayerFeedback";
import type { MultiplayerSession } from "./MultiplayerSession";
import { networkDiagnostics, networkReport } from "./NetworkDiagnostics";
import type { MoveInput, SelfState } from "./Protocol";
import { RemotePlayers } from "./RemotePlayers";
import { RemoteProjectiles } from "./RemoteProjectiles";
import { RemoteProjection } from "./RemoteProjection";
import { RemoteWildlife } from "./RemoteWildlife";
export class MultiplayerGame {
  private ui!: MultiplayerUICoordinator;
  private vehicleWorld!: VehicleWorld;
  private disposed = false;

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

  private buildings!: BuildingWorld;
  private builder!: BuildingController;
  private interaction!: InteractionSystem;
  private held!: HeldItemRenderer;
  private targeting!: ResourceTargeting;
  private animals!: RemoteWildlife;
  private weather!: WeatherRenderer;
  private audio!: AnimalAudio;
  private footsteps!: FootstepAudio;
  private underwater!: WaterPresentation;
  private preparation!: RenderPreparation;
  private rendering = false;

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

  private receivedAt = 0;

  constructor(readonly session: MultiplayerSession) {}
  async start(): Promise<void> {
    const welcome = this.session.welcome!;
    this.renderer = await createRenderer(MultiplayerUICoordinator.canvas);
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
      this.ui?.startup.ready &&
      this.ready &&
      this.session.state === "Connected";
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
      !this.ui.startup.ready && this.world.chunks.isStartupMesh(mesh);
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
    this.world.grass.buildings = store.buildings;
    this.builder = new BuildingController(
      store.buildings,
      this.buildings,
      this.camera,
      this.input,
      this.player,
      this.terrain,
      (x, z) => this.world.generator.waterLevel(x, z),
    );
    const vehicleValidation = new VehicleController(store.vehicles, this.physics, this.player.swimming.water!, () => this.world.generator, (x,z) => this.terrain.hasSupport(x,z));
    store.buildings.vehiclePlacement!.validate = p => vehicleValidation.validatePlacement(p);
    this.vehicleWorld = new VehicleWorld(this.scene, store.vehicles, this.physics, this.interaction, id => { void this.session.command({ type: "vehicleEnter", vehicle: id }); }, false, id => { void this.session.command({ type: "vehiclePickup", vehicle: id }).then(result => { store.notice = result.ok ? "Vehicle packed into your backpack." : result.error ?? "Cannot pack vehicle"; }); });
    this.session.onVehicles = s => { store.vehicles.restore(s, store.seed); };
    if (this.session.vehicles) this.session.onVehicles(this.session.vehicles);
    const client = this;
    this.ui = new MultiplayerUICoordinator({
      get world() {
        return client.world;
      },
      get connectionState() {
        return client.session.state;
      },
      get nearbyPlayers() {
        return client.session.room?.state.players.size ?? 0;
      },
      get interactionHint() {
        return client.interaction.current?.prompt ?? store.notice;
      },
      get fishing() {
        return client.session.nearby?.fishing;
      },
      simulation: this.session.simulation,
      disconnect: () => this.session.disconnect(),
      dropConnection: () =>
        this.session.room?.connection.close(4010, "Development reconnect test"),
      resync: () => this.session.room?.send("resync"),
      networkReport,
      testing: {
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
      mutations: store,
      input: this.input,
      player: this.player,
      builder: this.builder,
      get canOpenUI() {
        return (
          client.ready &&
          client.session.state === "Connected" &&
          !store.survival.dead
        );
      },
      flying: false,
      multiplayer: true,
      exitVehicle: () => { void this.session.command({ type: "vehicleExit" }); },
      exitFlight: () => {},
      stopCamera: () => {},
      clearTarget: () => this.targeting?.clear(),
      useItem: (slot) => {
        void this.session.command({ type: "use", slot });
      },
      respawn: () => {
        void this.session.command({ type: "respawn" });
      },
    });
    this.ui.initialize();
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
    this.footsteps = new FootstepAudio(this.audio, () => this.world.generator);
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
    this.builder.onMessage = (text) => {
      store.notice = text;
    };
    this.input.onSecondary = () => {
      if (this.builder.active) this.builder.close();
    };
    this.input.onToggleBuilding = () => {
      if (!store.survival.dead) {
        if (this.builder.active) this.builder.toggleMenu();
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
        if (p.type === "campfire") this.ui.openFire(id);
        else this.ui.openContainer(id);
      } else {
        void this.session.command({ type: "toggle", target: id });
      }
    };
    this.session.onNearby = (w) => {
      if (this.disposed) return;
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
      if (this.disposed) return;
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
      if (this.disposed) return;
      applyAttributes(this.player.stats, store.attributes);
      this.self = s;
      this.receivedAt = performance.now();
      if (this.ready && this.session.state === "Connected") {
        this.player.setEnabled(!s.vehicle && s.health > 0);
        this.prediction.reconcile(s);
        this.player.stats.oxygen = this.projection.store.survival.stats.oxygen;
        if (s.health <= 0) {
          this.ui.closeWorkspaces(true);
          this.input.release();
          this.builder.exit();
        }
      }
    };
    this.session.onSnapshot = (s) => {
      if (this.disposed) return;
      this.remotes.snapshot(s);
      this.animals.motion(s);
      this.projectiles.snapshot(s);
    };
    this.session.onStatus = (state) => {
      if (this.disposed) return;
      this.ui.status(state);
      if (state !== "Connected") {
        this.input.release();
        this.prediction.reset();
      } else {
        this.seq = this.self?.seq ?? this.seq;
        this.prediction.reset();
        this.remotes.reset();
        this.animals.resetInterpolation();
      }
    };
    this.ui.mount();
    this.ui.startup.begin();
    this.world.chunks.startupLoading = true;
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
    this.footsteps.update(dt, this.player, this.input.active && !store.survival.dead && this.session.state === "Connected");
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
    this.vehicleWorld.update(dt, this.camera);
    this.ui.updateWorkspaces(dt);
    for (let i = 0; i < 6; i++) {
      if (this.input.consume(`Digit${i + 1}`))
        void this.session.command({ type: "select", slot: i });
    }
    this.feedback.update(
      time,
      dt,
      this.ready &&
        !this.player.mounted &&
        !store.survival.dead &&
        !this.input.suspended &&
        !this.builder.active &&
        this.session.state === "Connected",
    );
    if (this.input.active && this.ready && !store.survival.dead) {
      this.builder.update(time / 1000, dt);
      this.interaction.update(this.player.collider);
      if (
        this.input.consume("KeyE") ||
        this.input.consume(this.input.useKey) ||
        this.input.consume("Interact")
      ) {
        if (this.player.mounted) void this.session.command({ type: "vehicleExit" });
        else if (this.interaction.current) this.interaction.interact(this.input.down("ShiftLeft") || this.input.down("ShiftRight"));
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
      if (isRod && !this.builder.active && !this.player.mounted) {
        if (mouse && !this.fishingHeld && phase === "idle")
          void this.session.command({ type: "fish", operation: "start" });
        if (!mouse && this.fishingHeld && phase === "charging")
          void this.session.command({ type: "fish", operation: "cast" });
      }
      this.fishingHeld = mouse;
      if (
        !isRod &&
        !this.player.mounted &&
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
    this.ui.updateHUD(
      time,
      this.recentFPS,
      this.lastDraws,
      this.lastTriangles,
      this.ready,
    );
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
          if (this.disposed) return;
          this.ui.startup.afterRender(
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
          if (this.disposed) return;
          this.input.release();
          this.ui.renderingFailed(error);
        })
        .finally(() => {
          if (this.disposed) return;
          this.lastDraws = this.renderer.info.render.drawCalls;
          this.lastTriangles = this.renderer.info.render.triangles;
          this.rendering = false;
        });
    }
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    this.renderer?.setAnimationLoop(null);
    this.ui?.dispose();
    this.input?.dispose();
    this.remotes?.dispose();
    this.preparation?.dispose();
    this.projectiles?.dispose();
    this.feedback?.dispose();
    this.builder?.dispose();
    this.buildings?.dispose();

    this.held?.dispose();
    this.projection?.dispose();
    this.animals?.dispose();
    this.weather?.dispose();
    this.footsteps?.dispose();
    this.audio?.dispose();
    this.underwater?.dispose();
    this.fishingLine.geometry.dispose();
    this.fishingLine.material.dispose();
    this.bobber.geometry.dispose();
    this.bobber.material.dispose();
    this.vehicleWorld?.dispose();
    this.player?.dispose();
    this.terrain?.dispose();
    this.world?.dispose();
    this.physics?.dispose();
    this.renderer?.dispose();
  }
}
