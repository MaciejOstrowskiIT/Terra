import { DefinitionRegistry } from "../mods/DefinitionRegistry";

export const attributeKeys = [
  "health",
  "stamina",
  "oxygen",
  "damage",
  "armor",
  "movement",
  "harvesting",
  "crafting",
] as const;
export type Attribute = (typeof attributeKeys)[number];
/** Additive bonuses: health/stamina/oxygen are points, all other values are fractions. */
export type Bonuses = Partial<Record<Attribute, number>>;
export interface SkillDefinition {
  id: string;
  name: string;
  description: string;
  /** Trusted activity IDs; mods can attach new skills to existing gameplay. */
  activities: string[];
  xpScale: number;
  bonuses: Bonuses;
}
export interface PerkDefinition {
  id: string;
  name: string;
  description: string;
  skill: string;
  level: number;
  ranks: number;
  cost: number;
  prerequisites: { id: string; rank: number }[];
  bonuses: Bonuses;
}
export interface ProgressionModifier {
  id: string;
  skill?: string;
  xpMultiplier: number;
  bonuses: Bonuses;
}
const skill = (
  id: string,
  name: string,
  activities: string[],
  bonuses: Bonuses,
): SkillDefinition => ({
  id: `terra:${id}`,
  name,
  description: `Improve ${name.toLowerCase()} by practicing it.`,
  activities,
  xpScale: 1,
  bonuses,
});
export const skillRegistry = new DefinitionRegistry<SkillDefinition>([
  skill("woodcutting", "Woodcutting", ["woodcutting"], { harvesting: 0.002 }),
  skill("mining", "Mining", ["mining"], { harvesting: 0.002 }),
  skill("foraging", "Foraging", ["foraging"], { harvesting: 0.001 }),
  skill("swords", "Swords", ["swords"], { damage: 0.002 }),
  skill("axes", "Axes", ["axes"], { damage: 0.002 }),
  skill("spears", "Spears", ["spears"], { damage: 0.002 }),
  skill("archery", "Archery", ["archery"], { damage: 0.002 }),
  skill("defense", "Defense", ["defense"], { health: 0.2, armor: 0.001 }),
  skill("swimming", "Swimming", ["swimming"], { oxygen: 0.5 }),
  skill("endurance", "Endurance", ["endurance"], {
    stamina: 0.4,
    movement: 0.001,
  }),
  skill("fishing", "Fishing", ["fishing"], { stamina: 0.1 }),
  skill("smithing", "Smithing", ["smithing"], { crafting: 0.002 }),
  skill("crafting", "Crafting", ["crafting"], { crafting: 0.002 }),
  skill("building", "Building", ["building"], { stamina: 0.1 }),
  skill("hunting-cooking", "Hunting / Cooking", ["hunting", "cooking"], {
    health: 0.1,
  }),
]);
const perk = (
  id: string,
  name: string,
  skillId: string,
  bonuses: Bonuses,
  parent?: string,
): PerkDefinition => ({
  id: `terra:${id}`,
  name,
  skill: `terra:${skillId}`,
  description:
    name + " improves your derived attributes. Each rank costs one point.",
  level: parent ? 10 : 3,
  ranks: 3,
  cost: 1,
  prerequisites: parent ? [{ id: `terra:${parent}`, rank: 2 }] : [],
  bonuses,
});
export const perkRegistry = new DefinitionRegistry<PerkDefinition>([
  perk("woodsman", "Woodsman", "woodcutting", { harvesting: 0.04 }),
  perk("prospector", "Prospector", "mining", { harvesting: 0.04 }, "woodsman"),
  perk("survivor", "Survivor", "foraging", { health: 5 }),
  perk(
    "vitality",
    "Vitality",
    "defense",
    { health: 8, armor: 0.01 },
    "survivor",
  ),
  perk("swordmaster", "Swordmaster", "swords", { damage: 0.04 }),
  perk("berserker", "Berserker", "axes", { damage: 0.04 }),
  perk("lancer", "Lancer", "spears", { damage: 0.04 }),
  perk("marksman", "Marksman", "archery", { damage: 0.04 }),
  perk("diver", "Diver", "swimming", { oxygen: 12 }),
  perk("runner", "Runner", "endurance", { stamina: 8, movement: 0.025 }),
  perk("angler", "Angler", "fishing", { stamina: 5 }),
  perk("artisan", "Artisan", "crafting", { crafting: 0.08 }),
  perk(
    "metallurgist",
    "Metallurgist",
    "smithing",
    { crafting: 0.08 },
    "artisan",
  ),
  perk("builder", "Builder", "building", { stamina: 6 }),
  perk("provisioner", "Provisioner", "hunting-cooking", {
    health: 5,
    stamina: 5,
  }),
]);
export const progressionModifiers =
  new DefinitionRegistry<ProgressionModifier>();

/** Shared by the mod catalog and tests; reject cycles and non-finite/excessive effects. */
export function validateProgressionDefinitions(
  skills: SkillDefinition[],
  perks: PerkDefinition[],
  modifiers: ProgressionModifier[],
): void {
  const s = new Map(skills.map((d) => [d.id, d])),
    p = new Map(perks.map((d) => [d.id, d]));
  const label = (v: unknown) =>
    typeof v === "string" &&
    v.length > 0 &&
    v.length < 1000 &&
    !/[<>\u0000-\u001f]/.test(v);
  const bonuses = (b: Bonuses) =>
    b &&
    Object.entries(b).every(
      ([k, v]) =>
        attributeKeys.includes(k as Attribute) &&
        typeof v === "number" &&
        Number.isFinite(v) &&
        v >= 0 &&
        v <= (["health", "stamina", "oxygen"].includes(k) ? 1000 : 2),
    );
  for (const d of skills)
    if (
      !label(d.name) ||
      !label(d.description) ||
      !Array.isArray(d.activities) ||
      !d.activities.length ||
      d.activities.length > 32 ||
      !d.activities.every(label) ||
      !Number.isFinite(d.xpScale) ||
      d.xpScale <= 0 ||
      d.xpScale > 10 ||
      !bonuses(d.bonuses)
    )
      throw new Error("Invalid skill " + d.id);
  for (const d of perks)
    if (
      !label(d.name) ||
      !label(d.description) ||
      !s.has(d.skill) ||
      !Number.isInteger(d.level) ||
      d.level < 1 ||
      d.level > 100 ||
      !Number.isInteger(d.ranks) ||
      d.ranks < 1 ||
      d.ranks > 10 ||
      !Number.isInteger(d.cost) ||
      d.cost < 1 ||
      d.cost > 10 ||
      !bonuses(d.bonuses) ||
      !Array.isArray(d.prerequisites) ||
      !d.prerequisites.every(
        (r) =>
          p.has(r.id) &&
          Number.isInteger(r.rank) &&
          r.rank > 0 &&
          r.rank <= p.get(r.id)!.ranks,
      )
    )
      throw new Error("Invalid perk " + d.id);
  const visit = (id: string, path: Set<string>) => {
    if (path.has(id)) throw new Error("Cyclic perk prerequisite " + id);
    const next = new Set(path);
    next.add(id);
    for (const r of p.get(id)!.prerequisites) visit(r.id, next);
  };
  for (const id of p.keys()) visit(id, new Set());
  for (const d of modifiers)
    if (
      (d.skill && !s.has(d.skill)) ||
      !Number.isFinite(d.xpMultiplier) ||
      d.xpMultiplier < 0 ||
      d.xpMultiplier > 10 ||
      !bonuses(d.bonuses)
    )
      throw new Error("Invalid progression modifier " + d.id);
}
