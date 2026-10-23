import { upgradeRule, itemLevel } from "../crafting/EquipmentStats";
import * as THREE from "three/webgpu";
import type { InputManager } from "../core/InputManager";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { PlayerController } from "../player/PlayerController";
import type { FirstPersonCameraController } from "../player/FirstPersonCameraController";
import type { AnimalWorld, ActiveAnimal } from "../wildlife/AnimalWorld";
import type { AITarget } from "../wildlife/AnimalAIController";
import type { BuildingWorld } from "../building/BuildingWorld";
import type { GatheringSystem } from "../resources/GatheringSystem";
import type { Vec3 } from "../building/BuildingRegistry";
import { ITEMS } from "../items/ItemRegistry";
import { animalCarcassId } from "../wildlife/WildlifeService";
import {
  weaponRegistry,
  ARROWS,
  type WeaponDefinition,
} from "./WeaponRegistry";
import { HitboxSystem, type CombatHit } from "./HitboxSystem";
import { DamageSystem } from "./DamageSystem";
import { ProjectileSystem } from "./ProjectileSystem";
import { CombatAnimationController } from "./CombatAnimationController";
import { CombatFeedbackSystem } from "./CombatFeedbackSystem";
import { defenseConfig, type DamageEvent } from "./CombatTypes";
interface Swing {
  weapon: WeaponDefinition;
  uid: string | undefined;
  id: string;
  elapsed: number;
  claimed: boolean;
  harvestTried: boolean;
}
export class CombatSystem {
  readonly damage: DamageSystem;
  readonly hitboxes: HitboxSystem;
  readonly projectiles: ProjectileSystem;
  readonly animation = new CombatAnimationController();
  readonly feedback: CombatFeedbackSystem;
  readonly defense = { ...defenseConfig };
  private tick = 0;
  private sequence = 0;
  private session =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  private swing: Swing | null = null;
  private drawing = false;
  private drawTime = 0;
  private bowUid = "";
  private recovery = 0;
  private blocking = false;
  private guardStun = 0;
  private dodgeTime = 0;
  private dodgeCooldown = 0;
  private lastTip: Vec3 | null = null;
  private direction = new THREE.Vector3();
  private lastTarget: CombatHit | null = null;
  private targetElapsed = 1;
  onSwing: () => void = () => {};
  constructor(
    private store: WorldMutationStore,
    physics: PhysicsWorld,
    private player: PlayerController,
    private camera: THREE.PerspectiveCamera,
    private input: InputManager,
    private look: FirstPersonCameraController,
    private animals: AnimalWorld,
    buildings: BuildingWorld,
    private gathering: GatheringSystem,
    scene: THREE.Scene,
  ) {
    this.hitboxes = new HitboxSystem(
      physics,
      animals,
      buildings,
      player.collider,
    );
    this.damage = new DamageSystem(store, animals, () => this.feet());
    this.projectiles = new ProjectileSystem(scene, this.hitboxes);
    this.projectiles.onRecover = (position, item, direction) => {
      this.store.buildings.createItemLoot(position, item, 1, direction);
    };
    this.feedback = new CombatFeedbackSystem(
      scene,
      camera,
      store,
      animals,
      look,
    );
    animals.externalTargetHUD = true;
    animals.onCombatAttack = (actor, target) =>
      this.animalAttack(actor, target);
    this.damage.defend = (e) => this.defend(e);
    this.damage.onResult = (r) => {
      if (r.event.targetId === "player") this.animation.state.hit = 0.25;
      this.feedback.result(r);
    };
    this.projectiles.onImpact = (hit, event) => {
      if (hit.kind === "animal" || hit.kind === "structure")
        this.damage.apply({
          ...event,
          baseDamage:
            event.baseDamage *
            (hit.kind === "structure"
              ? Number(event.weaponId === "stone-arrow" ? 0.08 : 0.035)
              : 1),
        });
      else this.feedback.impact(hit.point);
    };
  }
  get usesSecondary(): boolean {
    return Boolean(this.weapon()?.block || this.weapon()?.kind === "bow");
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
  ): Promise<void> {
    await this.projectiles.warm(renderer, this.camera, scene);
    await this.feedback.warm(renderer, scene);
  }
  private feet(): Vec3 {
    return [
      this.player.position.x,
      this.player.position.y - this.player.height / 2,
      this.player.position.z,
    ];
  }
  private eye(): Vec3 {
    const p = this.feet();
    p[1] += this.player.crouching ? 0.94 : 1.62;
    return p;
  }
  private weapon(): WeaponDefinition | undefined {
    const a = this.gathering.equipment.instance,
      w = weaponRegistry.get(this.gathering.equipment.definition.id);
    return w
      ? {
          ...w,
          damage:
            w.damage *
            this.player.stats.damageMultiplier *
            (1 + (itemLevel(a) - 1) * (upgradeRule(w.id)?.damage ?? 0)),
        }
      : undefined;
  }
  private nextId(): string {
    return `attack:${this.session}:${++this.sequence}`;
  }
  private event(
    id: string,
    weapon: WeaponDefinition,
    hit: CombatHit,
  ): DamageEvent {
    return {
      attackId: id,
      attackerId: "player",
      targetId: hit.id,
      weaponId: weapon.id,
      damageType: weapon.damageType,
      baseDamage:
        weapon.damage * (hit.kind === "structure" ? weapon.structure : 1),
      location: hit.location,
      position: hit.point,
      sourcePosition: this.feet(),
      tick: this.tick,
      projectile: false,
      knockback: weapon.knockback,
    };
  }
  private wear(uid: string | undefined): boolean {
    if (!uid) return true;
    return this.store.inventory.atomic((d) => {
      const slot = 30 + this.store.selectedSlot,
        a = d.slots[slot];
      if (
        !a ||
        a.uid !== uid ||
        a.durability === undefined ||
        this.store.inventory.isLocked(slot)
      )
        return false;
      a.durability -= ITEMS[a.itemId].equipment?.wearPerHit ?? 1;
      if (a.durability <= 0) d.slots[slot] = null;
      return true;
    }, false).ok;
  }
  private defend(e: DamageEvent): {
    modifier: number;
    blocked: boolean;
    dodged: boolean;
    guardBroken: boolean;
  } {
    const none = {
      modifier: 1,
      blocked: false,
      dodged: false,
      guardBroken: false,
    };
    if (
      this.dodgeTime >= this.defense.invulnerableStart &&
      this.dodgeTime <= this.defense.invulnerableEnd
    )
      return { ...none, modifier: 0, dodged: true };
    if (!this.blocking || e.projectile) return none;
    const p = this.feet(),
      dx = e.sourcePosition[0] - p[0],
      dz = e.sourcePosition[2] - p[2],
      length = Math.hypot(dx, dz) || 1,
      front =
        (-Math.sin(this.look.yaw) * dx - Math.cos(this.look.yaw) * dz) / length;
    if (front < Math.cos(((this.defense.blockCone / 2) * Math.PI) / 180))
      return none;
    const cost = Math.max(8, e.baseDamage * this.defense.blockStamina);
    if (!this.player.stats.spend(cost)) {
      this.player.stats.spend(this.player.stats.stamina);
      this.blocking = false;
      this.guardStun = this.defense.guardBreak;
      return { ...none, guardBroken: true };
    }
    return { ...none, modifier: this.defense.blockMultiplier, blocked: true };
  }
  private dodge(): void {
    if (
      this.dodgeCooldown > 0 ||
      !this.player.grounded ||
      !this.player.stats.spend(this.defense.dodgeCost)
    )
      return;
    let x =
        this.input.touch.x +
        Number(this.input.down("KeyD")) -
        Number(this.input.down("KeyA")),
      z =
        this.input.touch.z +
        Number(this.input.down("KeyS")) -
        Number(this.input.down("KeyW"));
    if (x === 0 && z === 0) z = -1;
    const length = Math.hypot(x, z),
      yaw = this.look.yaw;
    const dx = (x * Math.cos(yaw) + z * Math.sin(yaw)) / length,
      dz = (-x * Math.sin(yaw) + z * Math.cos(yaw)) / length;
    this.cancelAttack();
    this.blocking = false;
    this.dodgeTime = 0.0001;
    this.dodgeCooldown = this.defense.dodgeCooldown;
    this.player.startDodge(
      dx,
      dz,
      this.defense.dodgeSpeed,
      this.defense.dodgeDuration,
    );
    this.feedback.notice("DODGE");
  }
  step(dt: number, enabled: boolean, worldActive: boolean): void {
    if (!worldActive) {
      this.cancel();
      return;
    }
    this.tick++;
    this.feedback.step(dt);
    this.projectiles.step(dt);
    this.animation.step(dt);
    this.guardStun = Math.max(0, this.guardStun - dt);
    this.recovery = Math.max(0, this.recovery - dt);
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt);
    if (this.dodgeTime > 0) {
      this.dodgeTime += dt;
      if (this.dodgeTime > this.defense.dodgeDuration) this.dodgeTime = 0;
    }
    if (!enabled || !this.store.survival.canAct()) {
      this.cancel();
      return;
    }
    if (this.input.consume("AltLeft")) this.dodge();
    const attackPressed = this.input.consume("Mouse0"),
      attackHeld = this.input.down("Mouse0");
    const weapon = this.weapon(),
      instance = this.gathering.equipment.instance,
      uid = instance?.uid;
    if (
      (this.swing &&
        (this.swing.uid !== this.gathering.equipment.toolUid ||
          this.swing.weapon.id !== weapon?.id)) ||
      (this.drawing && (this.bowUid !== uid || weapon?.kind !== "bow"))
    )
      this.cancelAttack();
    this.blocking = Boolean(
      weapon?.block &&
      this.input.down("Mouse2") &&
      !this.swing &&
      !this.drawing &&
      this.guardStun === 0 &&
      this.dodgeTime === 0,
    );
    this.animation.state.blocking = this.blocking;
    this.player.combatSpeedMultiplier =
      this.dodgeTime > 0
        ? 1
        : this.blocking
          ? 0.55
          : this.drawing
            ? 0.65
            : this.swing
              ? 0.85
              : 1;
    if (this.swing) {
      this.advanceSwing(dt);
      return;
    }
    if (
      !weapon ||
      this.blocking ||
      this.dodgeTime > 0 ||
      this.recovery > 0 ||
      this.store.survival.useRemaining > 0
    )
      return;
    if (weapon.kind === "bow") {
      if (attackHeld || attackPressed) {
        if (!this.drawing) {
          if (!this.ammo()) {
            this.feedback.notice("NO ARROWS");
            this.recovery = 0.5;
            return;
          }
          this.drawing = true;
          this.drawTime = 0;
          this.bowUid = uid ?? "";
          this.feedback.sound("draw", this.eye());
        }
        if (!this.player.stats.spend(4 * dt)) {
          this.cancelAttack();
          this.feedback.notice("NOT ENOUGH STAMINA");
          return;
        }
        this.drawTime += dt;
        this.animation.state.phase = "drawing";
        this.animation.state.style = "bow";
        this.animation.state.draw = Math.min(
          1,
          this.drawTime / (weapon.drawTime ?? 1.2),
        );
      } else if (this.drawing) this.fire(weapon);
    } else if (attackHeld || attackPressed) {
      if (
        this.store.inventory.isLocked(30 + this.store.selectedSlot) ||
        !this.player.stats.spend(weapon.stamina)
      ) {
        this.feedback.notice("NOT ENOUGH STAMINA / ITEM RESERVED");
        this.recovery = 0.25;
        return;
      }
      this.swing = {
        weapon,
        uid: this.gathering.equipment.toolUid,
        id: this.nextId(),
        elapsed: 0,
        claimed: false,
        harvestTried: false,
      };
      this.lastTip = null;
      this.recovery = weapon.windup + weapon.active + weapon.recovery;
      this.animation.melee(weapon, 0);
      this.feedback.sound("swing", this.eye());
      this.onSwing();
    }
  }
  private advanceSwing(dt: number): void {
    const swing = this.swing!;
    swing.elapsed += dt;
    const w = swing.weapon;
    this.animation.melee(w, swing.elapsed);
    if (
      swing.elapsed >= w.windup &&
      swing.elapsed <= w.windup + w.active &&
      !swing.claimed
    ) {
      const progress = (swing.elapsed - w.windup) / w.active,
        origin = this.eye();
      this.camera.getWorldDirection(this.direction);
      const pitch = Math.asin(this.direction.y),
        center = Math.atan2(this.direction.x, this.direction.z),
        arc = (w.arc * Math.PI) / 180;
      // Both radial samples and the swept tip edge run at fixed physics frequency.
      for (const offset of [-0.07, 0.07]) {
        const angle = center + (progress - 0.5) * arc + offset,
          end: Vec3 = [
            origin[0] + Math.sin(angle) * Math.cos(pitch) * w.range,
            origin[1] + Math.sin(pitch) * w.range,
            origin[2] + Math.cos(angle) * Math.cos(pitch) * w.range,
          ];
        const radial = this.hitboxes.trace(origin, end, 0.1),
          swept = this.lastTip
            ? this.hitboxes.trace(this.lastTip, end, 0.08)
            : null;
        this.lastTip = end;
        const sweptDistance = swept
          ? Math.hypot(
              swept.point[0] - origin[0],
              swept.point[1] - origin[1],
              swept.point[2] - origin[2],
            )
          : Infinity;
        const hit =
          radial && swept
            ? radial.distance < sweptDistance
              ? radial
              : swept
            : (radial ?? swept);
        if (hit) {
          const sight = this.hitboxes.trace(origin, hit.point, 0.02);
          if (
            sight &&
            (sight.kind === "solid" || sight.kind === "structure") &&
            (sight.id !== hit.id || sight.kind !== hit.kind)
          ) {
            this.contact(swing, sight);
          } else this.contact(swing, hit);
          break;
        }
      }
      if (!swing.claimed && !swing.harvestTried && progress >= 0.45) {
        swing.harvestTried = true;
        if (
          this.gathering.strike(
            performance.now() / 1000,
            this.player.collider,
            w.range,
          )
        ) {
          swing.claimed = true;
        }
      }
    }
    if (swing.elapsed >= w.windup + w.active + w.recovery) {
      this.swing = null;
      this.animation.idle();
    }
  }
  private contact(swing: Swing, hit: CombatHit): void {
    const origin = this.eye();
    if (
      Math.hypot(
        hit.point[0] - origin[0],
        hit.point[1] - origin[1],
        hit.point[2] - origin[2],
      ) >
      swing.weapon.range + 0.05
    )
      return;
    if (hit.kind === "carcass") {
      const a = this.animals.active.get(hit.id);
      if (
        a &&
        this.store.wildlife.harvest(hit.id, animalCarcassId(a.ai.record))
      )
        this.animals.removeHarvested(hit.id);
      swing.claimed = true;
      return;
    }
    if (hit.kind === "solid") {
      if (!swing.harvestTried) {
        swing.harvestTried = true;
        this.gathering.strike(
          performance.now() / 1000,
          this.player.collider,
          swing.weapon.range,
        );
      }
      this.feedback.impact(hit.point);
      swing.claimed = true;
      return;
    }
    if (
      hit.kind === "structure" &&
      (!this.store.buildings.get(hit.id) ||
        this.store.buildings.get(hit.id)?.type === "loot-bag")
    ) {
      swing.claimed = true;
      return;
    }
    if (
      hit.kind === "animal" &&
      (!this.animals.active.has(hit.id) ||
        this.animals.active.get(hit.id)!.ai.record.dead)
    )
      return;
    if (!this.wear(swing.uid)) {
      this.cancelAttack();
      return;
    }
    swing.claimed = true;
    this.damage.apply(this.event(swing.id, swing.weapon, hit));
  }
  private ammo(): number | undefined {
    const slots = this.store.inventory.slots;
    for (const id of ["stone-arrow", "wooden-arrow"])
      for (let i = 0; i < 36; i++)
        if (slots[i]?.itemId === id && !this.store.inventory.isLocked(i))
          return i;
    return undefined;
  }
  private fire(w: WeaponDefinition): void {
    const charge = Math.min(1, this.drawTime / (w.drawTime ?? 1.2)),
      slot = this.ammo();
    this.drawing = false;
    if (
      this.drawTime < 0.15 ||
      slot === undefined ||
      !this.projectiles.available ||
      this.player.stats.stamina < w.stamina
    ) {
      this.animation.idle();
      return;
    }
    const ammo = this.store.inventory.get(slot)!,
      bowSlot = 30 + this.store.selectedSlot;
    if (
      !this.store.inventory.atomic((d) => {
        const a = d.slots[slot],
          bow = d.slots[bowSlot];
        if (
          !a ||
          a.uid !== ammo.uid ||
          !bow ||
          bow.uid !== this.bowUid ||
          this.store.inventory.isLocked(bowSlot)
        )
          return false;
        if (--a.quantity === 0) d.slots[slot] = null;
        bow.durability = (bow.durability ?? 1) - 1;
        if (bow.durability! <= 0) d.slots[bowSlot] = null;
        return true;
      }, false).ok
    ) {
      this.animation.idle();
      return;
    }
    this.player.stats.spend(w.stamina);
    const origin = this.eye();
    this.camera.getWorldDirection(this.direction);
    const velocity =
      (w.velocity?.[0] ?? 18) +
      ((w.velocity?.[1] ?? 48) - (w.velocity?.[0] ?? 18)) * charge;
    const event: DamageEvent = {
      attackId: this.nextId(),
      attackerId: "player",
      targetId: "",
      weaponId: ammo.itemId,
      damageType: "piercing",
      baseDamage: w.damage * (0.4 + 0.6 * charge) * ARROWS[ammo.itemId].damage,
      location: "torso",
      position: origin,
      sourcePosition: this.feet(),
      tick: this.tick,
      projectile: true,
      knockback: w.knockback,
    };
    this.projectiles.spawn(
      origin,
      [
        this.direction.x * velocity,
        this.direction.y * velocity,
        this.direction.z * velocity,
      ],
      event,
    );
    this.store.survival.onChange(true);
    this.recovery = w.recovery;
    this.animation.state.phase = "release";
    this.animation.state.progress = 0;
    this.animation.state.draw = 0;
    this.feedback.sound("release", origin);
    this.onSwing();
  }
  private animalAttack(actor: ActiveAnimal, target: AITarget): void {
    const targetAnimal = this.animals.active.get(target.id),
      feet = target.id === "player" ? this.feet() : target.position,
      height =
        target.id === "player"
          ? this.player.height
          : (targetAnimal?.ai.definition.height ?? 1);
    const biteHeight =
      actor.position[1] + (actor.ai.definition.id === "boar" ? 0.55 : 1.15);
    const point: Vec3 = [
        feet[0],
        target.id === "player"
          ? Math.max(
              feet[1] + 0.15,
              Math.min(feet[1] + height * 0.95, biteHeight),
            )
          : feet[1] + height * 0.55,
        feet[2],
      ],
      location =
        target.id === "player"
          ? this.hitboxes.playerLocation(point, feet, height)
          : "torso";
    this.damage.apply({
      attackId: this.nextId(),
      attackerId: actor.id,
      targetId: target.id,
      weaponId: actor.ai.definition.id,
      damageType: actor.ai.definition.id === "boar" ? "blunt" : "slashing",
      baseDamage: actor.ai.definition.damage,
      location,
      position: point,
      sourcePosition: [...actor.position],
      tick: this.tick,
      projectile: false,
      knockback: 0,
    });
  }
  render(dt: number, enabled: boolean, alpha: number): void {
    this.targetElapsed += dt;
    if (this.targetElapsed >= 0.08) {
      this.targetElapsed = 0;
      this.camera.getWorldDirection(this.direction);
      const origin = this.eye(),
        range = this.weapon()?.range ?? 3;
      this.lastTarget = enabled
        ? this.hitboxes.trace(
            origin,
            [
              origin[0] + this.direction.x * range,
              origin[1] + this.direction.y * range,
              origin[2] + this.direction.z * range,
            ],
            0.035,
            false,
          )
        : null;
    }
    if (this.animation.state.phase === "release") {
      this.animation.state.progress = Math.min(
        1,
        this.animation.state.progress + dt / 0.3,
      );
      if (this.animation.state.progress === 1) this.animation.idle();
    }
    this.feedback.action(
      this.drawing
        ? "Shot Power"
        : this.blocking
          ? "BLOCKING"
          : this.dodgeTime > 0
            ? "DODGING"
            : "",
      this.drawing
        ? this.animation.state.draw
        : this.blocking
          ? this.player.stats.stamina / 100
          : 1,
      this.drawing,
    );
    this.projectiles.render(alpha);
    this.feedback.render(dt, enabled, this.lastTarget, this.hitboxes);
  }
  private cancelAttack(): void {
    this.swing = null;
    this.drawing = false;
    this.lastTip = null;
    this.animation.idle();
  }
  cancel(): void {
    this.cancelAttack();
    this.blocking = false;
    this.animation.state.blocking = false;
    this.player.combatSpeedMultiplier = 1;
    this.dodgeTime = 0;
    this.player.cancelDodge();
  }
  reset(): void {
    this.cancel();
    this.look.clearShake();
    this.recovery = 0;
    this.guardStun = 0;
    this.dodgeCooldown = 0;
    this.projectiles.clear();
    this.hitboxes.clear();
    this.damage.clear();
    this.feedback.clear();
    this.lastTarget = null;
  }
  dispose(): void {
    this.animals.onCombatAttack = () => {};
    this.projectiles.dispose();
    this.feedback.dispose();
  }
}
