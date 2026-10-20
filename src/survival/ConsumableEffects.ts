import type { PlayerStats } from "../player/PlayerStats";
import type { StatusEffects, EffectId } from "./StatusEffects";
/** Item data describes effects; inventory ownership and charge removal stay in the transaction owner. */
export interface ConsumableEffect {
  hunger?: number;
  thirst?: number;
  health?: number;
  stamina?: number;
  temperature?: number;
  status?: { id: EffectId; duration: number };
  charges?: number;
}
export const CONSUMABLES: Record<string, ConsumableEffect> = {
  ...Object.fromEntries(
    ["raw-fish", "trout", "carp", "perch", "cod", "mackerel"].map((id, i) => [
      id,
      {
        hunger: 10 + i * 2,
        status: { id: "food-poisoning" as const, duration: 40 },
      },
    ]),
  ),
  "cooked-fish": { hunger: 38, thirst: 3, health: 2 },
  "raw-meat": { hunger: 15, status: { id: "food-poisoning", duration: 75 } },
  "small-raw-meat": {
    hunger: 8,
    status: { id: "food-poisoning", duration: 45 },
  },
  "cooked-meat": { hunger: 45 },
  "cooked-small-meat": { hunger: 25 },
  berries: { hunger: 8, thirst: 4 },
  mushrooms: { hunger: 12, status: { id: "food-poisoning", duration: 45 } },
  "cooked-mushrooms": { hunger: 28 },
  "edible-greens": { hunger: 10, thirst: 2 },
  "clean-water": { thirst: 35, charges: 3 },
  "dirty-water": {
    thirst: 25,
    charges: 3,
    status: { id: "food-poisoning", duration: 60 },
  },
};
export function applyConsumableEffect(
  stats: PlayerStats,
  effects: StatusEffects,
  effect: ConsumableEffect,
): void {
  for (const key of ["hunger", "thirst", "health", "stamina"] as const)
    stats[key] = Math.max(
      0,
      Math.min(
        key === "health"
          ? stats.config.maxHealth
          : key === "stamina"
            ? stats.config.maxStamina
            : 100,
        stats[key] + (effect[key] ?? 0),
      ),
    );
  stats.bodyTemperature = Math.max(
    25,
    Math.min(45, stats.bodyTemperature + (effect.temperature ?? 0)),
  );
  if (effect.status) effects.refresh(effect.status.id, effect.status.duration);
}
