import { HitboxSystem, type CombatHit } from "../src/combat/HitboxSystem";
import {
  weaponRegistry,
  type WeaponDefinition,
} from "../src/combat/WeaponRegistry";
import {
  effectiveItem,
  itemLevel,
  upgradeRule,
} from "../src/crafting/EquipmentStats";
import {
  LOCATION_MULTIPLIERS,
  type DamageResult,
} from "../src/combat/CombatTypes";
import type { Vec3 } from "../src/building/BuildingRegistry";
import type { AuthorityDomain } from "./AuthorityDomain";
import type { ServerPlayer } from "./Simulation";
import { combatXP } from "../src/progression/ProgressionGameplay";
import { arrowSurvivesShot } from "../src/combat/ArrowRecovery";
interface Attack {
  id: string;
  due: number;
  until: number;
  weapon: WeaponDefinition;
  uid?: string;
  lastTip: Vec3 | null;
  ammo?: string;
}
interface Projectile {
  id: string;
  owner: string;
  position: { x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
  weapon: WeaponDefinition;
  age: number;
  ammo: string;
  recoverable: boolean;
}
export class ServerCombat {
  private attacks: Attack[] = [];
  readonly projectiles: Projectile[] = [];
  private hitboxes = new Map<string, HitboxSystem>();
  private sequence = 0;
  constructor(private domain: AuthorityDomain) {}
  removePlayer(id: string): void {
    this.hitboxes.delete(id);
    this.attacks = this.attacks.filter((a) => a.id !== id);
    for (let i = this.projectiles.length - 1; i >= 0; i--)
      if (this.projectiles[i].owner === id) this.projectiles.splice(i, 1);
  }
  private boxes(actor: ServerPlayer): HitboxSystem {
    let boxes = this.hitboxes.get(actor.id);
    if (!boxes) {
      boxes = new HitboxSystem(
        this.domain.sim.physics,
        this.domain.animals,
        { physics: this.domain.buildingPhysics },
        actor.controller.collider,
      );
      this.hitboxes.set(actor.id, boxes);
    }
    return boxes;
  }
  private eye(actor: ServerPlayer): Vec3 {
    const c = actor.controller;
    return [c.position.x, c.position.y + c.height / 2 - 0.18, c.position.z];
  }
  attack(actor: ServerPlayer, target?: string) {
    const d = this.domain,
      p = d.players.get(actor.id)!,
      item = p.inventory.get(30 + p.selectedSlot),
      base = weaponRegistry.get(effectiveItem(item).id);
    if (!base)
      return { ok: false, error: "Equip a weapon or use an empty hotbar slot" };
    if (!p.survival.canAct() || p.inventory.isLocked(30 + p.selectedSlot))
      return {
        ok: false,
        error: "Cannot attack while using or reserving this item",
      };
    if (target) {
      const animal = d.animals.active.get(target);
      if (!animal || animal.record.dead)
        return { ok: false, error: "No live PvE target" };
    }
    if (d.sim.elapsed + 1e-8 < p.nextAttack)
      return { ok: false, error: "Attack cooldown" };
    if (this.attacks.length >= 32 || this.projectiles.length >= 64)
      return { ok: false, error: "Combat budget reached" };
    if (p.survival.stats.stamina < base.stamina)
      return { ok: false, error: "Not enough stamina" };
    const weapon = {
      ...base,
      damage:
        base.damage *
        p.survival.stats.damageMultiplier *
        (1 + (itemLevel(item) - 1) * (upgradeRule(base.id)?.damage ?? 0)),
    };
    let ammo: string | undefined;
    if (weapon.kind === "bow") {
      let arrow = p.inventory.slots.findIndex(
        (a) => a?.itemId === "stone-arrow",
      );
      if (arrow < 0)
        arrow = p.inventory.slots.findIndex(
          (a) => a?.itemId === "wooden-arrow",
        );
      const available = p.inventory.get(arrow);
      if (!available || !p.inventory.drop(arrow, 1, available.uid).ok)
        return { ok: false, error: "An arrow is required" };
      ammo = available.itemId;
    }
    if (!p.survival.stats.spend(weapon.stamina))
      return { ok: false, error: "Not enough stamina" };
    const due =
      d.sim.elapsed +
      (weapon.kind === "bow" ? (weapon.drawTime ?? 1) : weapon.windup);
    p.nextAttack = due + weapon.active + weapon.recovery;
    this.attacks.push({
      id: actor.id,
      due,
      until: due + weapon.active,
      weapon,
      uid: item?.uid,
      lastTip: null,
      ammo,
    });
    d.economyRevision++;
    return { ok: true };
  }
  private damage(
    actor: ServerPlayer,
    weapon: WeaponDefinition,
    hit: CombatHit,
    uid?: string,
  ): boolean {
    const d = this.domain,
      animal = d.animals.active.get(hit.id);
    if (!animal || animal.record.dead || hit.kind !== "animal") return false;
    const before = animal.record.health;
    const applied = d.withPlayer(actor.id, () =>
      d.wildlife.damage(
        hit.id,
        weapon.damage * LOCATION_MULTIPLIERS[hit.location],
        uid,
      ),
    );
    if (!applied) return false;
    if (!animal.record.debug)
      combatXP(
        d.players.get(actor.id)!.progression,
        animal.record,
        before - animal.record.health,
        weapon.id,
        d.sim.elapsed,
      );
    animal.ai.hurt = 0.25;
    animal.ai.notice(
      { id: actor.id, position: d.position(actor), alive: true, noise: 1 },
      true,
    );
    if (animal.record.dead) animal.collider?.setEnabled(false);
    const result: DamageResult = {
      applied: true,
      damage: before - animal.record.health,
      blocked: false,
      dodged: false,
      guardBroken: false,
      killed: animal.record.dead,
      event: {
        attackId: `hit:${actor.id}:${++this.sequence}`,
        attackerId: actor.id,
        targetId: hit.id,
        weaponId: weapon.id,
        damageType: weapon.damageType,
        baseDamage: weapon.damage,
        location: hit.location,
        position: hit.point,
        sourcePosition: d.position(actor),
        tick: d.sim.tick,
        projectile: weapon.kind === "bow",
        knockback: weapon.knockback,
      },
    };
    d.emit({ kind: "combat", result, health: animal.record.health });
    return true;
  }
  private swing(a: Attack, actor: ServerPlayer): boolean {
    const sim = this.domain.sim,
      boxes = this.boxes(actor),
      origin = this.eye(actor),
      w = a.weapon,
      progress = Math.max(
        0,
        Math.min(1, (sim.elapsed - a.due) / Math.max(0.001, w.active)),
      ),
      pitch = actor.input.pitch,
      center = actor.input.yaw + Math.PI,
      arc = (w.arc * Math.PI) / 180;
    for (const offset of [-0.07, 0.07]) {
      const angle = center + (progress - 0.5) * arc + offset,
        end: Vec3 = [
          origin[0] + Math.sin(angle) * Math.cos(pitch) * w.range,
          origin[1] + Math.sin(pitch) * w.range,
          origin[2] + Math.cos(angle) * Math.cos(pitch) * w.range,
        ],
        radial = boxes.trace(origin, end, 0.1, false),
        swept = a.lastTip ? boxes.trace(a.lastTip, end, 0.08) : null;
      a.lastTip = end;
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
      if (
        !hit ||
        Math.hypot(
          hit.point[0] - origin[0],
          hit.point[1] - origin[1],
          hit.point[2] - origin[2],
        ) >
          w.range + 0.05
      )
        continue;
      const sight = boxes.trace(origin, hit.point, 0.02, false);
      if (
        sight &&
        (sight.kind === "solid" || sight.kind === "structure") &&
        (sight.id !== hit.id || sight.kind !== hit.kind)
      ) {
        this.domain.emit({
          kind: "miss",
          attacker: actor.id,
          point: sight.point,
          blocked: true,
        });
        return true;
      }
      if (this.damage(actor, w, hit, a.uid)) return true;
      if (hit.kind === "solid" || hit.kind === "structure") {
        this.domain.emit({
          kind: "miss",
          attacker: actor.id,
          point: hit.point,
          blocked: true,
        });
        return true;
      }
    }
    if (sim.elapsed >= a.until) {
      this.domain.emit({
        kind: "miss",
        attacker: actor.id,
        point: origin,
        blocked: false,
      });
      return true;
    }
    return false;
  }
  step(dt: number): void {
    const d = this.domain,
      sim = d.sim;
    for (const [id, boxes] of this.hitboxes)
      if (!sim.players.has(id)) {
        boxes.clear();
        this.hitboxes.delete(id);
      }
    for (let i = this.attacks.length - 1; i >= 0; i--) {
      const a = this.attacks[i];
      if (a.due > sim.elapsed) continue;
      const actor = sim.players.get(a.id),
        p = d.players.get(a.id),
        item = p?.inventory.get(30 + (p?.selectedSlot ?? 0));
      if (
        !actor ||
        !p ||
        p.survival.dead ||
        item?.uid !== a.uid ||
        effectiveItem(item).id !== a.weapon.id
      ) {
        this.attacks.splice(i, 1);
        continue;
      }
      if (a.weapon.kind === "bow") {
        this.attacks.splice(i, 1);
        const worn = p.inventory.atomic((inv) => {
          const current = inv.slots[30 + p.selectedSlot];
          if (
            !current ||
            current.uid !== a.uid ||
            current.durability === undefined
          )
            return false;
          if (--current.durability <= 0) inv.slots[30 + p.selectedSlot] = null;
          return true;
        });
        if (!worn.ok) continue;
        const yaw = actor.input.yaw,
          pitch = actor.input.pitch,
          speed = a.weapon.velocity?.[1] ?? 32,
          origin = this.eye(actor);
        this.projectiles.push({
          id: `shot:${actor.id}:${sim.tick}:${++this.sequence}`,
          owner: actor.id,
          age: 0,
          ammo: a.ammo!,
          recoverable: arrowSurvivesShot(),
          weapon: a.weapon,
          position: { x: origin[0], y: origin[1], z: origin[2] },
          velocity: {
            x: -Math.sin(yaw) * Math.cos(pitch) * speed,
            y: Math.sin(pitch) * speed,
            z: -Math.cos(yaw) * Math.cos(pitch) * speed,
          },
        });
      } else if (this.swing(a, actor)) this.attacks.splice(i, 1);
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i],
        owner = sim.players.get(p.owner);
      p.age += dt;
      p.velocity.y -= 9.81 * dt;
      const to: Vec3 = [
        p.position.x + p.velocity.x * dt,
        p.position.y + p.velocity.y * dt,
        p.position.z + p.velocity.z * dt,
      ];
      const hit = owner
        ? this.boxes(owner).trace(
            [p.position.x, p.position.y, p.position.z],
            to,
            0.035,
          )
        : null;
      if (hit && owner) {
        if (!this.damage(owner, p.weapon, hit))
          d.emit({
            kind: "miss",
            attacker: owner.id,
            point: hit.point,
            blocked: true,
          });
        if (p.recoverable) {
          const length =
            Math.hypot(p.velocity.x, p.velocity.y, p.velocity.z) || 1;
          d.withPlayer(owner.id, () =>
            d.buildings.createItemLoot(
              [
                hit.point[0] - (p.velocity.x / length) * 0.02,
                hit.point[1] - (p.velocity.y / length) * 0.02,
                hit.point[2] - (p.velocity.z / length) * 0.02,
              ],
              p.ammo,
              1,
              [p.velocity.x, p.velocity.y, p.velocity.z],
            ),
          );
        }
      }
      if (hit || p.age > 5 || !owner) this.projectiles.splice(i, 1);
      else {
        p.position.x = to[0];
        p.position.y = to[1];
        p.position.z = to[2];
      }
    }
    for (const boxes of this.hitboxes.values()) boxes.captureMotion();
  }
}
