import { Vector3 } from "three/webgpu";
import type RAPIER from "@dimforge/rapier3d-compat";
import type { ItemDefinition } from "../items/ItemRegistry";
import { ITEMS } from "../items/ItemDefinitions";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
import type { MaterialKind } from "./ResourceIdentity";
import { applyResourceHit, AttackCooldown } from "./HarvestingRules";
import type { HarvestFeedback } from "./HarvestEffects";
import type { ResourceTargeting } from "./ResourceTargeting";
import { EquipmentService } from "../equipment/EquipmentService";

/** Resource rules are independent of future combat/enemy damage. */
export class GatheringSystem {
  private cooldown = new AttackCooldown();
  private nextQuery = 0;
  private direction = new Vector3();
  onMelee: (
    tool: ItemDefinition,
    uid: string | undefined,
    exclude: RAPIER.Collider,
  ) => boolean = () => false;
  onReward: (amount: number, material: MaterialKind) => void = () => {};
  onSwing: () => void = () => {};
  onBlocked: (message: string) => void = () => {};
  readonly equipment: EquipmentService;
  constructor(
    readonly store: WorldMutationStore,
    readonly targeting: ResourceTargeting,
    private terrainPhysics: Pick<TerrainPhysicsManager, "removeResource">,
    readonly effects: HarvestFeedback,
    private getDirection: (target: Vector3) => Vector3,
  ) {
    this.equipment = new EquipmentService(store);
  }
  get selectedItem() {
    return this.equipment.definition;
  }
  update(
    now: number,
    dt: number,
    attacking: boolean,
    enabled: boolean,
    exclude: RAPIER.Collider,
  ): void {
    this.effects.update(now, dt);
    if (!enabled || !this.store.ready) {
      this.targeting.clear();
      return;
    }
    if (now >= this.nextQuery) {
      this.targeting.update(exclude);
      this.nextQuery = now + 0.05;
    }
    const tool = this.selectedItem;
    if (!attacking || !tool || !this.cooldown.tryAttack(now, tool)) return;
    this.onSwing();
    if (this.onMelee(tool, this.equipment.toolUid, exclude)) {
      this.targeting.clear();
      return;
    }
    this.targeting.update(exclude); // Recheck reach/occlusion at the instant of impact.
    this.strike(now, exclude);
  }
  strike(
    now: number,
    exclude: RAPIER.Collider,
    maxRange = this.targeting.reach,
  ): boolean {
    if (!this.store.survival.canAct()) return false;
    const tool = this.selectedItem;
    if (tool.category !== "tool" || !tool.damage) return false;
    this.targeting.update(exclude);
    const target = this.targeting.target;
    if (
      !target ||
      target.distance > maxRange ||
      this.store.isRemoved(target.resource.id)
    )
      return false;
    const result = applyResourceHit(
      target.resource,
      this.store.get(target.resource.id),
      tool,
    );
    if (!result) {
      if (target.resource.ore)
        this.onBlocked(
          "This deposit needs a mining pick of the required tier.",
        );
      return false;
    }
    if (
      !this.store.commitHit(
        result.mutation,
        result.material,
        result.reward,
        this.equipment.toolUid,
      )
    ) {
      this.onBlocked(
        "Inventory full or tool reserved. Free a slot to keep gathering.",
      );
      return false;
    }
    this.effects.hit(target, now);
    if (result.reward > 0) this.onReward(result.reward, result.material);
    if (result.destroyed) {
      target.chunk.hideResource(target.resource.id);
      this.terrainPhysics.removeResource(target.resource.id);
      this.effects.destroy(target, this.getDirection(this.direction), now);
      this.targeting.clear();
    }
    return true;
  }
  clear(): void {
    this.effects.clear();
    this.targeting.clear();
    this.nextQuery = 0;
  }
}
