import type { DamageType } from "../combat/CombatTypes";
import type { ResourceKind } from "../resources/ResourceIdentity";

export interface ItemDefinition {
  id: string;
  name: string;
  description: string;
  icon: string;
  category: "tool" | "resource" | "consumable" | "placeable" | "armor";
  maxStack: number;
  weight: number;
  attributes?: import("../progression/ProgressionRegistry").Bonuses;
  armor?: {
    slot: "head" | "chest" | "legs";
    mitigation: Record<DamageType, number>;
  };
  durability?: number;
  miningTier?: number;
  cooldown?: number;
  meleeDamage?: number;
  damage?: Record<ResourceKind, number>;
  equipment?: {
    model:
      "axe" | "pickaxe" | "club" | "spear" | "sword" | "bow" | "torch" | "rod";
    wearPerHit: number;
    melee?: number;
  };
  placeable?: {
    kind: "campfire" | "storage" | "sleeping-bag" | "torch" | "station" | "vehicle";
    stage: 5 | 6 | 11 | 13 | 19;
  };
}
