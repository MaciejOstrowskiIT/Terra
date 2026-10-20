import { EFFECTS, type EffectId } from "./StatusEffects";

export interface SurvivalWarning {
  severity: "warning" | "damage";
  title: string;
  detail: string;
  hint: string;
}
const guidance: Partial<Record<EffectId, string>> = {
  freezing: "Get near a lit campfire. Shelter from rain and wind.",
  starving: "Eat food to stop starvation.",
  dehydrated: "Drink clean water to stop dehydration.",
  overheated: "Leave the heat and find a cooler place.",
  "food-poisoning": "Avoid raw food and dirty water. Let the illness wear off.",
};
/** Presentation reads the same active effects/rates as survival; it does not apply damage. */
export function survivalWarning(
  temperature: number,
  effects: readonly { id: EffectId }[],
  enabled = true,
  dead = false,
): SurvivalWarning | null {
  if (!enabled || dead) return null;
  const harmful = effects
    .filter((e) => EFFECTS[e.id].damage > 0)
    .sort((a, b) => EFFECTS[b.id].damage - EFFECTS[a.id].damage);
  if (harmful.length) {
    const rate = harmful.reduce((n, e) => n + EFFECTS[e.id].damage * 60, 0),
      cold = harmful.some((e) => e.id === "freezing");
    return {
      severity: "damage",
      title: `${cold ? "❄ " : ""}${harmful.map((e) => EFFECTS[e.id].label).join(" + ")} · −${rate.toFixed(1)} HP/min`,
      detail: cold
        ? `Body ${temperature.toFixed(1)} °C · cold damage below 35 °C.`
        : "These conditions are draining your health.",
      hint: harmful
        .map((e) => guidance[e.id])
        .filter(Boolean)
        .join(" "),
    };
  }
  if (temperature < 36)
    return {
      severity: "warning",
      title: "❄ You are getting cold",
      detail: `Body ${temperature.toFixed(1)} °C · no cold damage yet. Damage starts below 35 °C.`,
      hint: guidance.freezing!,
    };
  return null;
}
