export type EffectId =
  | "starving"
  | "dehydrated"
  | "cold"
  | "freezing"
  | "overheated"
  | "wet"
  | "rested"
  | "sheltered"
  | "food-poisoning";
export interface Effect {
  id: EffectId;
  remaining: number;
}
export const EFFECTS: Record<
  EffectId,
  { label: string; damage: number; stamina: number }
> = {
  starving: { label: "Starving", damage: 0.6, stamina: 0.55 },
  dehydrated: { label: "Dehydrated", damage: 1, stamina: 0.4 },
  cold: { label: "Cold", damage: 0, stamina: 0.75 },
  freezing: { label: "Freezing", damage: 0.12, stamina: 0.5 },
  overheated: { label: "Overheated", damage: 0.3, stamina: 0.7 },
  wet: { label: "Wet", damage: 0, stamina: 0.9 },
  rested: { label: "Rested", damage: 0, stamina: 1.3 },
  sheltered: { label: "Sheltered", damage: 0, stamina: 1 },
  "food-poisoning": { label: "Food poisoning", damage: 0.15, stamina: 0.6 },
};
export const EFFECT_DETAILS: Record<
  EffectId,
  { icon: string; description: string }
> = {
  starving: {
    icon: "◇",
    description:
      "Hunger is empty. Health drains slowly; stamina recovers more slowly.",
  },
  dehydrated: {
    icon: "◈",
    description:
      "Thirst is empty. Health drains rapidly; stamina recovery is reduced.",
  },
  cold: {
    icon: "❄",
    description: "Body temperature below 36 °C. Reduced stamina recovery.",
  },
  freezing: {
    icon: "❄",
    description: "Body temperature below 35 °C. Exposure damages health.",
  },
  overheated: {
    icon: "☀",
    description: "Body temperature above 38.5 °C. Cool down to stop damage.",
  },
  wet: {
    icon: "≈",
    description: "Wetness increases cold exposure and slows stamina recovery.",
  },
  rested: {
    icon: "✧",
    description:
      "Resting in a warm shelter improves stamina and health recovery.",
  },
  sheltered: {
    icon: "⌂",
    description:
      "Supported overhead cover and enclosing walls reduce cold exposure. An open doorway breaks enclosure.",
  },
  "food-poisoning": {
    icon: "✣",
    description:
      "Temporary illness damages health and doubles thirst drain. Repeated exposure refreshes its duration, without stacking.",
  },
};
export class StatusEffects {
  private entries = new Map<EffectId, number>();
  get active(): Effect[] {
    return [...this.entries].map(([id, remaining]) => ({ id, remaining }));
  }
  has(id: EffectId): boolean {
    return this.entries.has(id);
  }
  refresh(id: EffectId, seconds = 2): void {
    this.entries.set(id, Math.max(this.entries.get(id) ?? 0, seconds));
  }
  step(dt: number): void {
    for (const [id, t] of this.entries) {
      if (t <= dt) this.entries.delete(id);
      else this.entries.set(id, t - dt);
    }
  }
  remove(id: EffectId): void {
    this.entries.delete(id);
  }
  clear(): void {
    this.entries.clear();
  }
  restore(raw: unknown): void {
    this.clear();
    if (Array.isArray(raw))
      for (const e of raw)
        if (
          e &&
          Object.hasOwn(EFFECTS, e.id) &&
          Number.isFinite(e.remaining) &&
          e.remaining > 0
        )
          this.refresh(e.id, Math.min(3600, e.remaining));
  }
  get damage(): number {
    return this.active.reduce((v, e) => v + EFFECTS[e.id].damage, 0);
  }
  get stamina(): number {
    return this.active.reduce((v, e) => v * EFFECTS[e.id].stamina, 1);
  }
}
