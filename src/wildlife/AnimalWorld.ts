import { wildlifeWeatherPolicy } from "../weather/WeatherExposure";
import type { WeatherSample } from "../weather/WeatherState";
import * as THREE from "three/webgpu";
import RAPIER from "@dimforge/rapier3d-compat";
import {
  groups,
  Layers,
  PLAYER_QUERY,
  SOLID_MASK,
  type PhysicsWorld,
} from "../physics/PhysicsWorld";
import type { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import type { InteractionSystem } from "../interaction/InteractionSystem";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { PlayerController } from "../player/PlayerController";
import type { Vec3 } from "../building/BuildingRegistry";
import { animalRegistry, wildlifeConfig, type Species } from "./AnimalRegistry";
import { AnimalAIController, type AITarget } from "./AnimalAIController";
import {
  AnimalNavigation,
  emptyNavigation,
  type NavigationState,
} from "./AnimalNavigation";
import { AnimalRenderer, type AnimalVisual } from "./AnimalRenderer";
import { AnimalAudio } from "./AnimalAudio";
import { AnimalSpatialIndex } from "./AnimalSpatialIndex";
import { animalSpawns, type AnimalSpawn } from "./AnimalSpawning";
import { animalCarcassId, type AnimalRecord } from "./WildlifeService";
export interface ActiveAnimal extends AnimalVisual {
  id: string;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  navigation: NavigationState;
  aiElapsed: number;
  perception: Map<string, { at: number; visible: boolean }>;
  wasDead: boolean;
  stepElapsed: number;
  moveElapsed: number;
  knock: [number, number];
  knockTime: number;
}
export class AnimalWorld {
  weatherAt?: (x: number, z: number) => WeatherSample;
  externalTargetHUD = false;
  onCombatAttack: (actor: ActiveAnimal, target: AITarget) => void = () => {};
  readonly active = new Map<string, ActiveAnimal>();
  readonly config = { ...wildlifeConfig };
  readonly renderer: AnimalRenderer;
  readonly audio = new AnimalAudio();
  readonly navigation: AnimalNavigation;
  readonly spatial = new AnimalSpatialIndex<ActiveAnimal>();
  aiEnabled = true;
  averageAI = 0;
  now = 0;
  private controller: RAPIER.KinematicCharacterController;
  private owners = new Map<number, string>();
  private seed = "";
  private streamElapsed = 1;
  private accumulator = 0;
  private spawnCache = new Map<string, AnimalSpawn[]>();
  private direction = new THREE.Vector3();
  private audioDirection = new THREE.Vector3();
  private hud = document.createElement("div");
  private hudElapsed = 1;
  constructor(
    private store: WorldMutationStore,
    private physics: PhysicsWorld,
    private terrain: () => TerrainGenerator,
    private terrainPhysics: TerrainPhysicsManager,
    private player: PlayerController,
    private camera: THREE.PerspectiveCamera,
    scene: THREE.Scene,
    private interaction: InteractionSystem,
  ) {
    this.renderer = new AnimalRenderer(scene);
    this.navigation = new AnimalNavigation(physics, terrain, terrainPhysics);
    this.controller = physics.world.createCharacterController(0.025);
    this.controller.enableAutostep(0.25, 0.15, false);
    this.controller.enableSnapToGround(0.2);
    this.controller.setMaxSlopeClimbAngle(Math.PI / 4);
    this.controller.setSlideEnabled(true);
    this.hud.id = "animal-target";
    this.hud.hidden = true;
    this.hud.innerHTML =
      '<div><strong></strong><span></span></div><div class="animal-health"><i></i></div><small></small>';
    document.body.append(this.hud);
  }
  private playerPosition(): Vec3 {
    return [
      this.player.position.x,
      this.player.position.y - this.player.height / 2,
      this.player.position.z,
    ];
  }
  private target(id: string): AITarget | null {
    if (id === "player")
      return {
        id,
        position: this.playerPosition(),
        alive: !this.store.survival.dead,
        noise: this.player.crouching
          ? 0.4
          : this.player.sprinting
            ? 1.35
            : this.player.horizontalSpeed > 0.1
              ? 0.85
              : 0.6,
      };
    const a = this.active.get(id);
    return a
      ? { id, position: a.position, alive: !a.ai.record.dead, noise: 1 }
      : null;
  }
  private lineOfSight(a: ActiveAnimal, target: AITarget): boolean {
    const from = {
        x: a.position[0],
        y: a.position[1] + a.ai.definition.height * 0.8,
        z: a.position[2],
      },
      to = target.position,
      targetHeight =
        target.id === "player"
          ? this.player.height * 0.55
          : (this.active.get(target.id)?.ai.definition.height ?? 1) * 0.6;
    const dx = to[0] - from.x,
      dy = to[1] + targetHeight - from.y,
      dz = to[2] - from.z,
      distance = Math.hypot(dx, dy, dz);
    if (distance < 0.01) return true;
    return !this.physics.world.castRay(
      new RAPIER.Ray(from, {
        x: dx / distance,
        y: dy / distance,
        z: dz / distance,
      }),
      Math.max(0, distance - 0.1),
      true,
      undefined,
      groups(
        Layers.animal,
        Layers.terrain |
          Layers.obstacle |
          Layers.building |
          Layers.interactable,
      ),
      a.collider,
      a.body,
    );
  }
  private visible(a: ActiveAnimal, target: AITarget): boolean {
    const cached = a.perception.get(target.id),
      d = a.ai.definition;
    if (cached && this.now - cached.at < d.perceptionInterval)
      return cached.visible;
    const dx = target.position[0] - a.position[0],
      dz = target.position[2] - a.position[2],
      distance = Math.hypot(dx, target.position[1] - a.position[1], dz),
      range = d.detection * target.noise;
    const facing =
        (dx * Math.sin(a.ai.yaw) + dz * Math.cos(a.ai.yaw)) /
        (Math.hypot(dx, dz) || 1),
      hearing = distance < range * 0.25;
    const visible =
      target.alive &&
      distance <= range &&
      (hearing || facing >= Math.cos(((d.fov / 2) * Math.PI) / 180)) &&
      this.lineOfSight(a, target);
    if (a.perception.size > 6) a.perception.clear();
    a.perception.set(target.id, { at: this.now, visible });
    return visible;
  }
  private threat(a: ActiveAnimal): AITarget | null {
    const d = a.ai.definition,
      player = this.target("player")!,
      possible: AITarget[] = [];
    if (
      player.alive &&
      (d.temperament !== "defensive" ||
        Math.hypot(
          player.position[0] - a.position[0],
          player.position[2] - a.position[2],
        ) < 4.5)
    )
      possible.push(player);
    for (const other of this.spatial.nearby(
      a.position[0],
      a.position[2],
      d.detection,
    )) {
      if (other === a || other.ai.record.dead) continue;
      if (
        (d.temperament === "predator" &&
          other.ai.definition.temperament === "passive") ||
        (d.temperament === "passive" &&
          other.ai.definition.temperament === "predator")
      )
        possible.push({
          id: other.id,
          position: other.position,
          alive: true,
          noise: 1,
        });
    }
    possible.sort(
      (x, y) =>
        Math.hypot(
          x.position[0] - a.position[0],
          x.position[2] - a.position[2],
        ) -
        Math.hypot(
          y.position[0] - a.position[0],
          y.position[2] - a.position[2],
        ),
    );
    return possible.slice(0, 3).find((t) => this.visible(a, t)) ?? null;
  }
  private attack(a: ActiveAnimal, target: AITarget): void {
    const actual = this.target(target.id);
    if (
      !actual?.alive ||
      a.ai.record.dead ||
      this.store.survival.dead ||
      Math.hypot(
        a.position[0] - actual.position[0],
        a.position[1] - actual.position[1],
        a.position[2] - actual.position[2],
      ) > a.ai.definition.attackRange ||
      !this.lineOfSight(a, actual)
    )
      return;
    this.audio.play(
      a.ai.definition.id,
      "attack",
      a.position,
      this.playerPosition(),
    );
    if (
      Math.hypot(
        actual.position[0] - target.position[0],
        actual.position[2] - target.position[2],
      ) > (a.ai.definition.id === "boar" ? 1.2 : 1.0)
    )
      return;
    this.onCombatAttack(a, actual);
  }
  fixedStep(dt: number, enabled: boolean): void {
    if (!enabled || !this.aiEnabled || this.store.lastError) {
      this.accumulator = 0;
      return;
    }
    this.accumulator += dt;
    if (this.accumulator + 1e-8 < this.config.movementInterval) return;
    const elapsed = this.accumulator;
    this.accumulator = 0;
    this.now += elapsed;
    const started = performance.now();
    this.spatial.rebuild(this.active.values());
    for (const a of this.active.values()) {
      const r = a.ai.record;
      if (!this.store.wildlife.available(r)) continue;
      if (r.dead) {
        this.markDead(a);
        a.deathAge += elapsed;
        continue;
      }
      const distance = Math.hypot(
          a.position[0] - this.player.position.x,
          a.position[2] - this.player.position.z,
        ),
        interval =
          a.ai.state === "Attack"
            ? this.config.movementInterval
            : distance > 70
              ? this.config.farAIInterval
              : this.config.aiInterval;
      a.aiElapsed += elapsed;
      if (a.aiElapsed >= interval) {
        const old = a.ai.state;
        a.ai.tick(a.aiElapsed, {
          now: this.now,
          getTarget: (id) => this.target(id),
          findThreat: () => this.threat(a),
          visible: (target) => this.visible(a, target),
          attack: (target) => this.attack(a, target),
          weather: () => this.weatherPolicy(a),
        });
        a.aiElapsed = 0;
        if (a.ai.state === "Alert" && old !== "Alert")
          this.audio.play(
            r.species,
            "alert",
            a.position,
            this.playerPosition(),
          );
      }
      if (this.store.survival.dead) break;
      a.moveElapsed += elapsed;
      if (distance > 70 && a.moveElapsed < (distance > 120 ? 0.2 : 0.1))
        continue;
      const movementDt = a.moveElapsed;
      a.moveElapsed = 0;
      const dest = a.ai.destination,
        speed = a.ai.speed;
      let dx = 0,
        dz = 0;
      if (dest && speed > 0) {
        const direction = this.navigation.direction(
          a.position,
          dest,
          a.ai.definition,
          a.navigation,
          movementDt,
          this.now,
          this.store.buildings.revision,
        );
        dx = direction[0] * speed * movementDt;
        dz = direction[1] * speed * movementDt;
        for (const other of this.spatial.nearby(
          a.position[0],
          a.position[2],
          1.5,
        ))
          if (other !== a && !other.ai.record.dead) {
            const ox = a.position[0] - other.position[0],
              oz = a.position[2] - other.position[2],
              length = Math.hypot(ox, oz),
              clearance =
                a.ai.definition.radius + other.ai.definition.radius + 0.2;
            if (length > 0 && length < clearance) {
              dx += (ox / length) * (clearance - length) * movementDt * 2;
              dz += (oz / length) * (clearance - length) * movementDt * 2;
            }
          }
      }
      if (a.knockTime > 0) {
        dx += a.knock[0] * movementDt;
        dz += a.knock[1] * movementDt;
        a.knockTime -= movementDt;
      }
      if (
        !this.terrainPhysics.hasSupport(
          a.position[0] + dx,
          a.position[2] + dz,
          a.ai.definition.radius + 0.25,
        )
      ) {
        a.ai.stuck += movementDt;
        continue;
      }
      const ground =
        this.terrain().version === 2
          ? this.physics.ground(
              a.position[0] + dx,
              a.position[2] + dz,
              a.position[1] + 30,
            )
          : null;
      const height = ground
          ? a.position[1] + 30 - ground.timeOfImpact
          : this.terrain().height(a.position[0] + dx, a.position[2] + dz),
        dy = Math.max(
          -0.6,
          Math.min(0.35, height + 0.04 - a.position[1] - 0.04),
        );
      this.controller.computeColliderMovement(
        a.collider,
        { x: dx, y: dy, z: dz },
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        groups(Layers.animal, SOLID_MASK | Layers.player),
      );
      const move = this.controller.computedMovement(),
        length = Math.hypot(move.x, move.z);
      a.previous = [...a.position];
      a.position[0] += move.x;
      a.position[1] += move.y;
      a.position[2] += move.z;
      r.position = [...a.position];
      this.store.wildlife.spatial.update(r);
      a.body.setNextKinematicTranslation({
        x: a.position[0],
        y: a.position[1],
        z: a.position[2],
      });
      if (length > 0.005) {
        a.ai.yaw = Math.atan2(move.x, move.z);
        a.ai.stuck = Math.max(0, a.ai.stuck - movementDt * 2);
      } else if (speed > 0 && dest) a.ai.stuck += movementDt;
      else a.ai.stuck = 0;
      a.stepElapsed += movementDt;
      if (
        length > 0.005 &&
        distance < 22 &&
        a.stepElapsed > (speed > 3 ? 0.28 : 0.55)
      ) {
        a.stepElapsed = 0;
        this.audio.play(r.species, "step", a.position, this.playerPosition());
      }
    }
    this.averageAI =
      this.averageAI * 0.95 + (performance.now() - started) * 0.05;
  }
  private weatherPolicy(a: ActiveAnimal): {
    activity: number;
    seekCover: boolean;
    cover: Vec3 | null;
  } {
    const sample = this.weatherAt?.(a.position[0], a.position[2]);
    if (!sample) return { activity: 1, seekCover: false, cover: null };
    const policy = wildlifeWeatherPolicy(a.ai.definition.id, sample);
    let cover: Vec3 | null = null;
    if (policy.seekCover && !a.ai.target && a.ai.stuck < 3) {
      const roof = this.store.buildings
        .nearby(a.position[0], a.position[2], 22)
        .filter(
          (p) =>
            ["roof", "floor"].includes(p.type) &&
            Math.hypot(
              p.position[0] - a.position[0],
              p.position[2] - a.position[2],
            ) < 22 &&
            p.position[1] > a.position[1] + a.ai.definition.height + 0.2 &&
            p.position[1] < a.position[1] + 8 &&
            this.store.buildings.isSupported(p.id),
        )
        .sort(
          (left, right) =>
            Math.hypot(
              left.position[0] - a.position[0],
              left.position[2] - a.position[2],
            ) -
            Math.hypot(
              right.position[0] - a.position[0],
              right.position[2] - a.position[2],
            ),
        )[0];
      if (roof)
        cover = [
          roof.position[0],
          this.terrain().height(roof.position[0], roof.position[2]),
          roof.position[2],
        ];
      else {
        for (let i = 0; i < 4; i++) {
          const angle = (i * Math.PI) / 2 + a.phase * 0.01,
            dx = Math.cos(angle),
            dz = Math.sin(angle),
            hit = this.physics.world.castRay(
              new RAPIER.Ray(
                { x: a.position[0], y: a.position[1] + 1, z: a.position[2] },
                { x: dx, y: 0, z: dz },
              ),
              12,
              true,
              undefined,
              groups(Layers.animal, Layers.obstacle),
              a.collider,
            );
          if (
            hit &&
            this.terrainPhysics.resourceForCollider(hit.collider.handle)
          ) {
            const p = hit.collider.translation(),
              x = p.x - dx * 2,
              z = p.z - dz * 2;
            cover = [x, this.terrain().height(x, z), z];
            break;
          }
        }
      }
    }
    return { ...policy, cover };
  }
  private canLoad(r: AnimalRecord): boolean {
    const d = animalRegistry.get(r.species)!,
      p = r.position;
    if (this.terrain().version === 2) {
      if (!this.terrainPhysics.hasSupport(p[0], p[2], d.radius + 0.25))
        return false;
      const ground = this.physics.ground(p[0], p[2], p[1] + 30);
      if (!ground || ground.normal.y < 1 / Math.hypot(1, d.maxSlope))
        return false;
      const y = p[1] + 30 - ground.timeOfImpact;
      if (y < this.terrain().waterLevel(p[0], p[2]) + 1) return false;
      p[1] = y + 0.06;
    }
    if (!this.navigation.safe(p, d)) return false;
    for (const a of this.active.values())
      if (
        Math.hypot(
          a.position[0] - p[0],
          a.position[1] - p[1],
          a.position[2] - p[2],
        ) <
        d.radius + a.ai.definition.radius + 0.3
      )
        return false;
    const shape = r.dead
      ? new RAPIER.Cuboid(d.radius * 1.4, 0.18, d.radius * 1.5)
      : new RAPIER.Capsule(Math.max(0.01, d.height / 2 - d.radius), d.radius);
    return !this.physics.world.intersectionWithShape(
      { x: p[0], y: p[1] + (r.dead ? 0.25 : d.height / 2 + 0.04), z: p[2] },
      { x: 0, y: 0, z: 0, w: 1 },
      shape,
      undefined,
      groups(
        Layers.animal,
        Layers.obstacle |
          Layers.building |
          Layers.interactable |
          Layers.animal |
          Layers.player,
      ),
    );
  }
  private load(r: AnimalRecord): void {
    const d = animalRegistry.get(r.species)!,
      body = this.physics.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
          ...r.position,
        ),
      );
    const collider = this.physics.world.createCollider(
        RAPIER.ColliderDesc.capsule(
          Math.max(0.01, d.height / 2 - d.radius),
          d.radius,
        )
          .setTranslation(0, d.height / 2 + 0.04, 0)
          .setCollisionGroups(groups(Layers.animal)),
        body,
      ),
      ai = new AnimalAIController(r, d);
    const a: ActiveAnimal = {
      id: r.id,
      ai,
      position: [...r.position],
      previous: [...r.position],
      body,
      collider,
      navigation: emptyNavigation(),
      aiElapsed: (this.active.size % 5) * 0.04,
      perception: new Map(),
      wasDead: false,
      stepElapsed: 0,
      moveElapsed: 0,
      knock: [0, 0],
      knockTime: 0,
      deathAge: r.dead ? 1 : 0,
      phase: this.active.size * 1.7,
      display: new THREE.Vector3(...r.position),
      displayYaw: ai.yaw,
    };
    this.active.set(r.id, a);
    this.owners.set(collider.handle, r.id);
    if (r.dead) this.markDead(a);
  }
  private markDead(a: ActiveAnimal): void {
    if (a.wasDead) return;
    a.wasDead = true;
    a.ai.machine.transition("Dead");
    a.ai.speed = 0;
    a.ai.destination = null;
    const d = a.ai.definition;
    a.collider.setShape(
      new RAPIER.Cuboid(d.radius * 1.4, 0.2, Math.max(0.3, d.radius * 1.8)),
    );
    a.collider.setTranslationWrtParent({ x: 0, y: 0.25, z: 0 });
    a.body.setNextKinematicTranslation({
      x: a.position[0],
      y: a.position[1],
      z: a.position[2],
    });
    const carcassId = animalCarcassId(a.ai.record);
    this.interaction.targets.set(a.collider.handle, {
      kind: "carcass",
      prompt: `Harvest ${d.name.toLowerCase()} carcass`,
      interact: () => {
        if (this.store.wildlife.harvest(a.id, carcassId)) {
          this.unload(a.id);
          this.interaction.current = null;
        }
      },
    });
  }
  private react(a: ActiveAnimal, source: AITarget): void {
    a.ai.hurt = 0.6;
    const dx = a.position[0] - source.position[0],
      dz = a.position[2] - source.position[2],
      length = Math.hypot(dx, dz) || 1;
    a.knock = [(dx / length) * 2.5, (dz / length) * 2.5];
    a.knockTime = 0.18;
    this.audio.play(
      a.ai.record.species,
      a.ai.record.dead ? "death" : "hit",
      a.position,
      this.playerPosition(),
    );
    if (a.ai.record.dead) this.markDead(a);
    else {
      a.ai.notice(source, true);
      a.perception.clear();
    }
  }
  private rayTarget(exclude: RAPIER.Collider): ActiveAnimal | null {
    this.camera.getWorldDirection(this.direction);
    const hit = this.physics.world.castRay(
      new RAPIER.Ray(this.camera.position, this.direction),
      3,
      true,
      undefined,
      PLAYER_QUERY,
      exclude,
    );
    const id = hit ? this.owners.get(hit.collider.handle) : undefined;
    return id ? (this.active.get(id) ?? null) : null;
  }
  combatReaction(
    id: string,
    sourceId: string,
    position: Vec3,
    knockback: number,
  ): void {
    const a = this.active.get(id);
    if (!a) return;
    this.react(a, { id: sourceId, position, alive: true, noise: 1 });
    const dx = a.position[0] - position[0],
      dz = a.position[2] - position[2],
      length = Math.hypot(dx, dz) || 1;
    a.knock = [(dx / length) * knockback, (dz / length) * knockback];
  }
  removeHarvested(id: string): void {
    this.unload(id);
  }
  private stream(): void {
    const player = this.playerPosition();
    for (const a of this.active.values())
      if (
        Math.hypot(a.position[0] - player[0], a.position[2] - player[2]) >
          this.config.sleepRadius ||
        !this.store.wildlife.available(a.ai.record)
      )
        this.unload(a.id);
    if (this.active.size >= this.config.maxActive) return;
    const size = this.terrain().config.chunkSize,
      cx = Math.floor(player[0] / size),
      cz = Math.floor(player[2] / size),
      candidates: AnimalSpawn[] = [];
    // Restore runtime positions first: wandering/chasing across a cell never duplicates its spawn.
    for (const r of this.store.wildlife.spatial.nearby(
      player[0],
      player[2],
      this.config.simulationRadius,
    ))
      if (
        Math.hypot(r.position[0] - player[0], r.position[2] - player[2]) <
          this.config.simulationRadius &&
        this.store.wildlife.available(r) &&
        !this.active.has(r.id) &&
        this.active.size < this.config.maxActive &&
        this.canLoad(r)
      )
        this.load(r);
    for (let z = cz - 1; z <= cz + 1; z++)
      for (let x = cx - 1; x <= cx + 1; x++) {
        const key = `${x},${z}:${this.config.density}`;
        let list = this.spawnCache.get(key);
        if (!list) {
          list = animalSpawns(this.terrain(), x, z, this.config.density);
          this.spawnCache.set(key, list);
          if (this.spawnCache.size > 96)
            this.spawnCache.delete(this.spawnCache.keys().next().value!);
        }
        candidates.push(...list);
      }
    candidates.sort(
      (a, b) =>
        Math.hypot(a.position[0] - player[0], a.position[2] - player[2]) -
        Math.hypot(b.position[0] - player[0], b.position[2] - player[2]),
    );
    this.camera.getWorldDirection(this.direction);
    let added = 0;
    for (const candidate of candidates) {
      if (this.active.size >= this.config.maxActive || added >= 4) break;
      if (this.active.has(candidate.id)) continue;
      const previous = this.store.wildlife.records.get(candidate.id),
        p = previous && !previous.dead ? previous.position : candidate.position,
        dx = p[0] - player[0],
        dz = p[2] - player[2],
        distance = Math.hypot(dx, dz);
      if (
        distance > this.config.simulationRadius ||
        (!previous &&
          (distance < 14 ||
            (distance < 35 &&
              (dx * this.direction.x + dz * this.direction.z) / distance >
                0.55)))
      )
        continue;
      if (
        previous?.dead &&
        (previous.debug ||
          previous.respawnAt > this.store.survival.state.elapsed)
      )
        continue;
      const r = this.store.wildlife.ensure(
        candidate.id,
        candidate.species,
        candidate.position,
      );
      if (this.canLoad(r)) {
        this.load(r);
        added++;
      }
    }
  }
  update(dt: number, enabled: boolean, targeting: boolean): void {
    if (this.seed !== this.store.seed) {
      this.clear();
      this.seed = this.store.seed;
    }
    this.streamElapsed += dt;
    if (enabled && this.streamElapsed > 0.8) {
      this.streamElapsed = 0;
      this.stream();
    }
    this.renderer.update(
      dt,
      this.active.values(),
      this.camera.position,
      enabled && this.aiEnabled,
    );
    this.audio.update(dt, this.camera, this.audioDirection);
    this.hudElapsed += dt;
    if (!this.externalTargetHUD && this.hudElapsed >= 0.05) {
      this.hudElapsed = 0;
      const a = targeting ? this.rayTarget(this.player.collider) : null;
      this.hud.hidden = !a;
      if (a) {
        this.hud.querySelector("strong")!.textContent = a.ai.definition.name;
        this.hud.querySelector("span")!.textContent = a.ai.record.dead
          ? "CARCASS"
          : `${Math.ceil(a.ai.record.health)} / ${a.ai.definition.health}`;
        (this.hud.querySelector("i") as HTMLElement).style.transform =
          `scaleX(${a.ai.record.health / a.ai.definition.health})`;
        this.hud.querySelector("small")!.textContent = a.ai.record.dead
          ? "E / LMB · harvest carcass"
          : "LMB · melee attack";
      }
    }
  }
  spawn(species: Species): boolean {
    const d = animalRegistry.get(species);
    if (!d || this.active.size >= this.config.maxActive) return false;
    this.camera.getWorldDirection(this.direction);
    const x = this.player.position.x + this.direction.x * 8,
      z = this.player.position.z + this.direction.z * 8,
      p: Vec3 = [x, this.terrain().height(x, z) + 0.06, z];
    const candidate: AnimalRecord = {
      id: `a${this.store.generation.version}:${encodeURIComponent(this.store.seed)}:debug:${this.store.wildlife.nextDebugId}`,
      species,
      position: p,
      origin: p,
      health: d.health,
      dead: false,
      harvested: false,
      respawnAt: 0,
      carcassUntil: 0,
      generation: 0,
      debug: true,
    };
    if (!this.canLoad(candidate)) return false;
    this.store.wildlife.nextDebugId++;
    const r = this.store.wildlife.ensure(candidate.id, species, p, true);
    this.load(r);
    this.store.survival.onChange(true);
    return true;
  }
  playerDied(): void {
    for (const a of this.active.values())
      if (a.ai.target === "player") {
        a.ai.giveUp(this.now);
        a.navigation.path = [];
      }
  }
  removeNearby(): void {
    for (const a of [...this.active.values()]) {
      const r = a.ai.record;
      r.dead = true;
      r.health = 0;
      r.harvested = true;
      r.respawnAt =
        this.store.survival.state.elapsed +
        animalRegistry.get(r.species)!.respawn;
      this.unload(a.id);
    }
    this.store.survival.onChange(true);
  }
  private unload(id: string): void {
    const a = this.active.get(id);
    if (!a) return;
    if (
      this.interaction.current ===
      this.interaction.targets.get(a.collider.handle)
    )
      this.interaction.current = null;
    this.interaction.targets.delete(a.collider.handle);
    this.owners.delete(a.collider.handle);
    this.physics.world.removeRigidBody(a.body);
    this.active.delete(id);
  }
  clear(): void {
    for (const id of this.active.keys()) this.unload(id);
    this.spawnCache.clear();
    this.renderer.clear();
    this.accumulator = 0;
    this.hud.hidden = true;
  }
  dispose(): void {
    this.clear();
    this.physics.world.removeCharacterController(this.controller);
    this.renderer.dispose();
    this.audio.dispose();
    this.hud.remove();
  }
}
