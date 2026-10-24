export interface SkillView {
  id: string;
  name: string;
  description: string;
  level: number;
  xp: number;
  progress: number;
  xpCurrent: number;
  xpRequired: number;
}

export interface PerkView {
  id: string;
  skillId: string;
  name: string;
  description: string;
  rank: number;
  maxRank: number;
  cost: number;
  lockedReason?: string;
  prerequisites: string[];
  effects: string[];
}

export interface SkillsSnapshot {
  characterLevel: number;
  perkPoints: number;
  skills: SkillView[];
  perks: PerkView[];
}