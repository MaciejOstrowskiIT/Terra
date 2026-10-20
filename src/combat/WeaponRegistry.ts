import type { DamageType } from "./CombatTypes";
import { DefinitionRegistry } from "../mods/DefinitionRegistry";
export interface WeaponDefinition {
  id: string;
  kind: "melee" | "bow";
  damage: number;
  damageType: DamageType;
  range: number;
  stamina: number;
  windup: number;
  active: number;
  recovery: number;
  arc: number;
  knockback: number;
  block: boolean;
  structure: number;
  animation: "swing" | "thrust" | "bow";
  drawTime?: number;
  velocity?: [number, number];
}
const melee = (
  id: string,
  damage: number,
  damageType: DamageType,
  range: number,
  stamina: number,
  windup: number,
  active: number,
  recovery: number,
  arc: number,
  knockback: number,
  block: boolean,
  structure: number,
  animation: WeaponDefinition["animation"] = "swing",
): WeaponDefinition => ({
  id,
  kind: "melee",
  damage,
  damageType,
  range,
  stamina,
  windup,
  active,
  recovery,
  arc,
  knockback,
  block,
  structure,
  animation,
});
const definitions: WeaponDefinition[] = [
  melee("hands", 6, "blunt", 2.25, 3, 0.14, 0.12, 0.39, 65, 0.8, false, 0.03),
  melee(
    "wooden-club",
    22,
    "blunt",
    2.6,
    7,
    0.18,
    0.14,
    0.34,
    85,
    3,
    true,
    0.15,
  ),
  melee(
    "stone-axe",
    18,
    "slashing",
    2.7,
    8,
    0.18,
    0.12,
    0.3,
    75,
    2,
    true,
    0.35,
  ),
  melee(
    "reinforced-pickaxe",
    18,
    "piercing",
    2.7,
    9,
    0.22,
    0.14,
    0.34,
    60,
    1.6,
    false,
    0.25,
  ),
  melee(
    "stone-pickaxe",
    14,
    "piercing",
    2.7,
    8,
    0.2,
    0.12,
    0.32,
    55,
    1.5,
    false,
    0.25,
  ),
  melee(
    "stone-spear",
    24,
    "piercing",
    3.6,
    9,
    0.2,
    0.13,
    0.4,
    24,
    2,
    true,
    0.1,
    "thrust",
  ),
  melee(
    "iron-sword",
    32,
    "slashing",
    2.9,
    10,
    0.16,
    0.14,
    0.3,
    100,
    3.5,
    true,
    0.2,
  ),
  {
    id: "wooden-bow",
    kind: "bow",
    damage: 28,
    damageType: "piercing",
    range: 150,
    stamina: 10,
    windup: 0,
    active: 0,
    recovery: 0.45,
    arc: 0,
    knockback: 1.2,
    block: false,
    structure: 0.06,
    animation: "bow",
    drawTime: 1.2,
    velocity: [18, 48],
  },
];
export class WeaponRegistry extends DefinitionRegistry<WeaponDefinition> {
  constructor() {
    super(definitions);
  }
}
export const weaponRegistry = new WeaponRegistry();
for (const metal of ["bronze", "iron"])
  for (const kind of ["axe", "pickaxe", "sword", "spear"]) {
    const id = metal + "-" + kind;
    if (weaponRegistry.get(id) || (metal === "bronze" && kind === "spear"))
      continue;
    weaponRegistry.register(
      melee(
        id,
        (metal === "iron" ? 40 : 30) + (kind === "sword" ? 4 : 0),
        kind === "pickaxe" || kind === "spear" ? "piercing" : "slashing",
        kind === "spear" ? 3.8 : 2.8,
        10,
        0.18,
        0.13,
        0.3,
        kind === "spear" ? 25 : 90,
        3,
        true,
        0.3,
        kind === "spear" ? "thrust" : "swing",
      ),
    );
  }
export const ARROWS: Record<string, { damage: number; structure: number }> = {
  "wooden-arrow": { damage: 0.85, structure: 0.035 },
  "stone-arrow": { damage: 1.25, structure: 0.08 },
};
