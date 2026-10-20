import { ITEMS, type ItemDefinition } from "../items/ItemDefinitions";
import type { ResourceMutation } from "../persistence/WorldMutationStore";
import type { MaterialKind, ResourceKind } from "./ResourceIdentity";
import { oreDefinitions } from "../underground/UndergroundResourceGenerator";
import type { OreKind } from "../underground/CaveTypes";

export const RESOURCE_DEFINITIONS: Record<
  ResourceKind,
  { name: string; maxHealth: number; yield: number; material: MaterialKind }
> = {
  tree: { name: "Tree", maxHealth: 120, yield: 30, material: "wood" },
  rock: { name: "Boulder", maxHealth: 150, yield: 24, material: "stone" },
  bush: { name: "Fiber bush", maxHealth: 40, yield: 10, material: "fiber" },
};
export interface ResourceAddress {
  id: string;
  kind: ResourceKind;
  chunkX: number;
  chunkZ: number;
  ore?: OreKind;
}
export interface HarvestResult {
  mutation: ResourceMutation;
  reward: number;
  material: MaterialKind;
  destroyed: boolean;
  damage: number;
}

export function applyResourceHit(
  address: ResourceAddress,
  previous: ResourceMutation | undefined,
  tool: ItemDefinition,
): HarvestResult | null {
  const damage = tool.damage?.[address.kind] ?? 0;
  if (damage <= 0 || previous?.removed) return null;
  const ore = address.ore && oreDefinitions[address.ore];
  if (
    ore &&
    (tool.miningTier ?? (tool.id === "stone-pickaxe" ? 1 : 0)) < ore.tier
  )
    return null;
  const definition = ore
    ? { maxHealth: ore.health, yield: ore.yield, material: address.ore! }
    : RESOURCE_DEFINITIONS[address.kind];
  const state: ResourceMutation = previous ?? {
    ...address,
    health: definition.maxHealth,
    maxHealth: definition.maxHealth,
    removed: false,
    awarded: 0,
    totalYield: definition.yield,
  };
  const health = Math.max(0, state.health - damage),
    destroyed = health === 0;
  const awarded = destroyed
    ? state.totalYield
    : Math.floor(
        ((state.maxHealth - health) / state.maxHealth) * state.totalYield +
          1e-8,
      );
  return {
    mutation: { ...state, health, removed: destroyed, awarded },
    reward: Math.max(0, awarded - state.awarded),
    material: definition.material,
    destroyed,
    damage: Math.min(damage, state.health),
  };
}

/** No catch-up burst after a stalled frame, no bypass by changing hotbar slot. */
export class AttackCooldown {
  private next = 0;
  tryAttack(now: number, tool = ITEMS.hands): boolean {
    if (tool.category !== "tool" || now + 1e-9 < this.next) return false;
    this.next = now + (tool.cooldown ?? 0.65);
    return true;
  }
}
