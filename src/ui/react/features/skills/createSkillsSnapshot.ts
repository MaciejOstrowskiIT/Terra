import { skillRegistry, perkRegistry } from "../../../../progression/ProgressionRegistry";
import {
  ProgressionService,
  XP_THRESHOLDS,
} from "../../../../progression/ProgressionService";
import type { SkillsSnapshot } from "./types";

export function createSkillsSnapshot(
  progression: ProgressionService,
): SkillsSnapshot {
  const skills = skillRegistry.all().map((skill) => {
    const level = progression.levelOf(skill.id);
    const xp = progression.xpOf(skill.id);

    const base = XP_THRESHOLDS[level - 1];
    const next = XP_THRESHOLDS[Math.min(99, level)];

    const xpCurrent = level === 100 ? 0 : xp - base;
    const xpRequired = level === 100 ? 0 : next - base;

    return {
      id: skill.id,
      name: skill.name,
      description: skill.description,
      level,
      xp,
      progress: level === 100 ? 1 : xpRequired > 0 ? xpCurrent / xpRequired : 0,
      xpCurrent,
      xpRequired,
    };
  });

  const perks = perkRegistry.all().map((perk) => ({
    id: perk.id,
    skillId: perk.skill,
    name: perk.name,
    description: perk.description,
    rank: progression.rank(perk.id),
    maxRank: perk.ranks,
    cost: perk.cost,
    lockedReason: progression.perkLock(perk.id),
    prerequisites: perk.prerequisites.map((requirement) => requirement.id),
    effects: Object.entries(perk.bonuses).map(([key, value]) => {
      const amount = ["health", "stamina", "oxygen"].includes(key)
        ? `${value}`
        : `${Math.round(value * 100)}%`;

      return `+${amount} ${key} / rank`;
    }),
  }));

  return {
    characterLevel: progression.level,
    perkPoints: progression.points,
    skills,
    perks,
  };
}