import {
  effectiveItem,
  itemLevel,
  upgradeRule,
} from "../crafting/EquipmentStats";
import type { InventoryService } from "../inventory/InventoryService";
import type { PlayerStats } from "../player/PlayerStats";
import { weaponRegistry } from "../combat/WeaponRegistry";
import { itemRegistry } from "../items/ItemRegistry";
import type { ProgressionService } from "./ProgressionService";
import type { Bonuses } from "./ProgressionRegistry";

export interface CharacterAttributes {
  health: number;
  stamina: number;
  oxygen: number;
  damage: number;
  armor: number;
  movement: number;
  harvesting: number;
  crafting: number;
  weaponDamage: number;
  armorRating: number;
}
export function weaponSkill(id: string): string {
  const model = itemRegistry.get(id)?.equipment?.model;
  return `terra:${model === "bow" || id.endsWith("-arrow") ? "archery" : model === "sword" ? "swords" : model === "spear" ? "spears" : model === "axe" ? "axes" : "defense"}`;
}
export function deriveAttributes(
  progression: ProgressionService,
  inventory: InventoryService,
  selected: number,
): CharacterAttributes {
  const held = inventory.get(30 + selected),
    weapon = effectiveItem(held);
  const b: Bonuses = progression.bonuses(weaponSkill(weapon.id));
  let mitigation = 0;
  for (const slot of [37, 38, 39, 30 + selected]) {
    const a = inventory.get(slot);
    if (!a || (a.durability !== undefined && a.durability <= 0)) continue;
    const d = effectiveItem(a);
    for (const [k, value] of Object.entries(d.attributes ?? {}))
      b[k as keyof Bonuses] = (b[k as keyof Bonuses] ?? 0) + value;
    if (slot >= 37 && d.armor)
      mitigation +=
        (d.armor.mitigation.blunt +
          d.armor.mitigation.slashing +
          d.armor.mitigation.piercing) /
        9;
  }
  const cap = (n: number, max: number) => Math.max(0, Math.min(max, n));
  return {
    health: 100 + cap(b.health ?? 0, 400),
    stamina: 100 + cap(b.stamina ?? 0, 400),
    oxygen: 100 + cap(b.oxygen ?? 0, 400),
    damage: 1 + cap(b.damage ?? 0, 1),
    armor: cap(b.armor ?? 0, 0.5),
    movement: 1 + cap(b.movement ?? 0, 0.35),
    harvesting: 1 + cap(b.harvesting ?? 0, 1),
    crafting: 1 + cap(b.crafting ?? 0, 2),
    weaponDamage:
      (weaponRegistry.get(weapon.id)?.damage ?? 0) *
      (1 + (itemLevel(held) - 1) * (upgradeRule(weapon.id)?.damage ?? 0)) *
      (1 + cap(b.damage ?? 0, 1)),
    // Armor slots still use location/type-specific mitigation; armor above is additional protection.
    ...{ armorRating: mitigation },
  };
}
/** Apply only when inventory, selection or progression changes. Never refill health on equip/level-up. */
export function applyAttributes(
  stats: PlayerStats,
  a: CharacterAttributes,
): void {
  stats.config.maxHealth = a.health;
  stats.config.maxStamina = a.stamina;
  stats.maxOxygen = a.oxygen;
  stats.movementMultiplier = a.movement;
  stats.damageMultiplier = a.damage;
  stats.armorBonus = a.armor;
  stats.harvestingMultiplier = a.harvesting;
  stats.craftingMultiplier = a.crafting;
  stats.health = Math.min(stats.health, a.health);
  stats.stamina = Math.min(stats.stamina, a.stamina);
  stats.oxygen = Math.min(stats.oxygen, a.oxygen);
}
