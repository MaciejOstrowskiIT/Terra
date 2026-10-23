/** Rolled once when a shot is released, independently of its eventual target. */
export const ARROW_BREAK_CHANCE = 0.05;

export function arrowSurvivesShot(random: () => number = Math.random): boolean {
  return random() >= ARROW_BREAK_CHANCE;
}
