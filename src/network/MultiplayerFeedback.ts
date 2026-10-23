import * as THREE from "three/webgpu";
import { HitboxSystem, type CombatHit } from "../combat/HitboxSystem";
import { CombatFeedbackSystem } from "../combat/CombatFeedbackSystem";
import { weaponRegistry } from "../combat/WeaponRegistry";
import { EquipmentService } from "../equipment/EquipmentService";
import { GatheringHUD } from "../debug/GatheringHUD";
import { HarvestEffects } from "../resources/HarvestEffects";
import type { ResourceTargeting } from "../resources/ResourceTargeting";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { PlayerController } from "../player/PlayerController";
import type { FirstPersonCameraController } from "../player/FirstPersonCameraController";
import type { World } from "../world/World";
import type { AnimalAudio } from "../wildlife/AnimalAudio";
import { animalCarcassId } from "../wildlife/WildlifeService";
import type { RemoteWildlife } from "./RemoteWildlife";
import type { MultiplayerSession } from "./MultiplayerSession";
import type { WorldFeedback } from "./GameplayState";
interface Context {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  physics: PhysicsWorld;
  player: PlayerController;
  look: FirstPersonCameraController;
  world: World;
  store: WorldMutationStore;
  animals: RemoteWildlife;
  audio: AnimalAudio;
  session: MultiplayerSession;
  targeting: ResourceTargeting;
  buildings: import("../building/BuildingWorld").BuildingWorld;
  terrain: import("../physics/TerrainPhysicsManager").TerrainPhysicsManager;
}
/** Existing local effects project confirmed server events; they never grant items. */
export class MultiplayerFeedback {
  private effects: HarvestEffects;
  private gathering: GatheringHUD;
  private combat: CombatFeedbackSystem;
  private boxes: HitboxSystem;
  private equipment: EquipmentService;
  private gatheringView;
  private direction = new THREE.Vector3();
  private origin: import("../building/BuildingRegistry").Vec3 = [0, 0, 0];
  private end: import("../building/BuildingRegistry").Vec3 = [0, 0, 0];
  private aimed: CombatHit | null = null;
  private queryAt = 0;
  constructor(private context: Context) {
    const c = context;
    document.getElementById("hotbar")!.replaceChildren();
    this.equipment = new EquipmentService(c.store);
    this.gathering = new GatheringHUD(
      c.store,
      (slot) => c.store.selectSlot(slot),
      () => (c.session.state === "Connected" ? "Server connected" : "Offline"),
    );
    this.effects = new HarvestEffects(c.scene, c.world.chunks.detailResources);
    this.boxes = new HitboxSystem(
      c.physics,
      c.animals,
      c.buildings,
      c.player.collider,
    );
    this.combat = new CombatFeedbackSystem(
      c.scene,
      c.camera,
      c.store,
      { active: c.animals.active, audio: c.audio },
      c.look,
    );
    const equipment = this.equipment;
    this.gatheringView = {
      targeting: c.targeting,
      get selectedItem() {
        return equipment.definition;
      },
    };
    c.session.onFeedback = (event) => this.receive(event);
    c.session.onAction = (result) => {
      if (result.ok && c.store.notice === "Attack cooldown")
        c.store.notice = "";
      if (!result.ok) {
        c.store.notice = result.error ?? "Action rejected";
        this.combat.notice(c.store.notice);
      }
    };
  }
  async warm(renderer: THREE.WebGPURenderer): Promise<void> {
    await this.effects.warm(renderer, this.context.camera, this.context.scene);
    await this.combat.warm(renderer, this.context.scene);
  }
  private query(): void {
    const c = this.context;
    c.targeting.update(c.player.collider);
    c.camera.getWorldDirection(this.direction);
    this.origin[0] = c.camera.position.x;
    this.origin[1] = c.camera.position.y;
    this.origin[2] = c.camera.position.z;
    const range =
      weaponRegistry.get(this.equipment.definition.id)?.kind === "bow"
        ? 100
        : 4;
    for (let i = 0; i < 3; i++)
      this.end[i] = this.origin[i] + this.direction.getComponent(i) * range;
    this.aimed = this.boxes.trace(this.origin, this.end, 0.1, false);
    if (
      this.aimed?.kind === "animal" &&
      (!c.targeting.target ||
        this.aimed.distance <= c.targeting.target.distance)
    )
      c.targeting.clear();
  }
  attack(): number {
    const c = this.context,
      weapon = weaponRegistry.get(this.equipment.definition.id);
    this.query();
    this.gathering.swing();
    this.combat.sound("swing", this.origin);
    const resource = c.targeting.target;
    if (resource && weapon?.kind !== "bow") {
      void c.session.command({ type: "harvest", target: resource.resource.id });
      return (this.equipment.definition.cooldown ?? 0.65) * 1000;
    }
    if (this.aimed?.kind === "carcass") {
      const animal = c.animals.active.get(this.aimed.id);
      if (animal && this.aimed.distance <= 3)
        void c.session.command({
          type: "carcass",
          target: this.aimed.id,
          carcass: animalCarcassId(animal.ai.record),
        });
    } else
      void c.session.command({
        type: "attack",
        target: this.aimed?.kind === "animal" ? this.aimed.id : undefined,
      });
    return weapon
      ? ((weapon.kind === "bow" ? (weapon.drawTime ?? 1.2) : weapon.windup) +
          weapon.active +
          weapon.recovery) *
          1000
      : 650;
  }
  update(time: number, dt: number, enabled: boolean): void {
    if (enabled && time >= this.queryAt) {
      this.queryAt = time + 50;
      this.query();
    }
    if (!enabled) {
      this.context.targeting.clear();
      this.aimed = null;
    }
    this.effects.update(time / 1000, dt);
    this.gathering.update(dt, this.gatheringView, enabled);
    this.combat.step(dt);
    this.combat.render(dt, enabled, this.aimed, this.boxes);
    this.boxes.captureMotion();
  }
  private receive(event: WorldFeedback): void {
    const c = this.context,
      own =
        event.kind === "combat"
          ? event.result.event.attackerId === c.session.welcome!.playerId
          : event.attacker === c.session.welcome!.playerId;
    if (event.kind === "resource") {
      const m = event.mutation;
      c.store.mutations.set(m.id, { ...m });
      c.store.revision++;
      const chunk = c.world.chunks.chunks.get(`${m.chunkX},${m.chunkZ}`),
        resource = chunk?.resourceInstances.get(m.id);
      if (chunk && resource) {
        const target = {
            chunk,
            resource,
            point: new THREE.Vector3(...event.point),
            distance: c.camera.position.distanceTo(
              new THREE.Vector3(...event.point),
            ),
          },
          now = performance.now() / 1000;
        this.effects.hit(target, now);
        if (m.removed) {
          this.effects.destroy(
            target,
            new THREE.Vector3(...event.direction),
            now,
          );
          chunk.hideResource(m.id);
          c.terrain.removeResource(m.id);
        }
      }
      if (own && event.reward > 0)
        this.gathering.reward(event.reward, event.material);
      this.combat.result({
        applied: true,
        damage: event.damage,
        blocked: false,
        dodged: false,
        guardBroken: false,
        killed: m.removed,
        event: {
          attackId: `resource:${m.id}:${m.health}`,
          attackerId: own ? "player" : event.attacker,
          targetId: m.id,
          weaponId: this.equipment.definition.id,
          damageType: "blunt",
          baseDamage: event.damage,
          location: "torso",
          position: event.point,
          sourcePosition: event.point,
          tick: c.session.self?.tick ?? 0,
          projectile: false,
          knockback: 0,
        },
      });
    } else if (event.kind === "combat") {
      const animal = c.animals.active.get(event.result.event.targetId);
      if (animal) {
        animal.ai.record.health = event.health;
        animal.ai.record.dead = event.health <= 0;
        animal.ai.hurt = 0.25;
        animal.collider.setEnabled(event.health > 0);
      }
      this.combat.result({
        ...event.result,
        event: {
          ...event.result.event,
          attackerId: own ? "player" : event.result.event.attackerId,
        },
      });
      if (own)
        c.store.notice = `Hit · ${Math.round(event.result.damage)} damage`;
    } else if (event.blocked) {
      this.combat.impact(event.point);
      if (own) this.combat.notice("Strike blocked by an obstacle");
    }
  }
  dropChunk(key: string): void {
    this.effects.dropChunk(key);
  }
  dispose(): void {
    this.context.session.onFeedback = () => {};
    this.context.session.onAction = () => {};
    this.effects.dispose();
    this.gathering.dispose();
    this.combat.dispose();
    this.boxes.clear();
    const panel = document.getElementById("harvest-target");
    if (panel) panel.hidden = true;
  }
}
