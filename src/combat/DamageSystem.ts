import type { Vec3 } from "../building/BuildingRegistry";
import {
  LOCATION_MULTIPLIERS,
  type DamageEvent,
  type DamageResult,
} from "./CombatTypes";
import { ArmorSystem } from "./ArmorSystem";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import { combatXP } from "../progression/ProgressionGameplay";
import type { AnimalWorld } from "../wildlife/AnimalWorld";
import { modHooks } from "../mods/ModHooks";
export class DamageSystem {
  readonly armor: ArmorSystem;
  private seen = new Map<string, Set<string>>();
  defend: (event: DamageEvent) => {
    modifier: number;
    blocked: boolean;
    dodged: boolean;
    guardBroken: boolean;
  } = () => ({
    modifier: 1,
    blocked: false,
    dodged: false,
    guardBroken: false,
  });
  onResult: (result: DamageResult) => void = () => {};
  constructor(
    private store: WorldMutationStore,
    private animals: AnimalWorld,
    private playerPosition?: () => Vec3,
  ) {
    this.armor = new ArmorSystem(store);
  }
  apply(event: DamageEvent): DamageResult {
    const result: DamageResult = {
      applied: false,
      damage: 0,
      blocked: false,
      dodged: false,
      guardBroken: false,
      killed: false,
      event,
    };
    if (
      !Number.isFinite(event.baseDamage) ||
      event.baseDamage <= 0 ||
      !Number.isFinite(event.tick) ||
      !event.position.every(Number.isFinite) ||
      !event.sourcePosition.every(Number.isFinite) ||
      !Number.isFinite(event.knockback) ||
      !this.store.ready ||
      this.store.lastError ||
      this.store.survival.dead
    )
      return result;
    const targets = this.seen.get(event.attackId) ?? new Set<string>();
    if (targets.has(event.targetId)) return result;
    targets.add(event.targetId);
    this.seen.set(event.attackId, targets);
    if (this.seen.size > 512) this.seen.delete(this.seen.keys().next().value!);
    let damage =
      modHooks.damage(Math.min(1e5, event.baseDamage), event) *
      (LOCATION_MULTIPLIERS[event.location] ?? 1);
    if (event.targetId === "player") {
      const defense = this.defend(event);
      Object.assign(result, {
        blocked: defense.blocked,
        dodged: defense.dodged,
        guardBroken: defense.guardBroken,
      });
      damage *= Math.max(0, Math.min(1, defense.modifier));
      damage *= 1 - this.armor.mitigation(event.location, event.damageType);
      if (damage > 0) {
        this.armor.wear(event.location, damage);
        result.applied = this.store.survival.takeDamage(
          damage,
          `${event.weaponId} hit`,
          this.playerPosition?.() ?? event.position,
        );
      } else {
        result.applied = defense.dodged || defense.blocked;
        this.store.survival.onChange(true);
      }
      result.killed = this.store.survival.dead;
    } else {
      const animal = this.animals.active.get(event.targetId),
        building = this.store.buildings.get(event.targetId);
      if (animal && !animal.ai.record.dead) {
        result.applied = this.store.wildlife.damage(event.targetId, damage);
        if (result.applied) {
          this.animals.combatReaction(
            event.targetId,
            event.attackerId,
            event.sourcePosition,
            event.knockback,
          );
          result.killed = animal.ai.record.dead;
        }
      } else if (building && building.type !== "loot-bag") {
        result.applied = this.store.buildings.damage(event.targetId, damage);
        result.killed = !this.store.buildings.get(event.targetId);
      }
    }
    result.damage = result.applied ? damage : 0;
    if (result.applied) {
      if (event.targetId === "player")
        this.store.progression.award(
          "defense",
          Math.max(1, Math.min(20, Math.floor(damage / 2))),
          event.attackId,
          this.store.survival.state.realElapsed,
        );
      else if (event.attackerId === "player") {
        const animal = this.store.wildlife.records.get(event.targetId);
        if (animal && !animal.debug)
          combatXP(
            this.store.progression,
            animal,
            result.damage,
            event.weaponId,
            this.store.survival.state.realElapsed,
          );
      }
      this.store.survival.onChange(true);
      this.onResult(result);
    }
    return result;
  }
  clear(): void {
    this.seen.clear();
  }
}
