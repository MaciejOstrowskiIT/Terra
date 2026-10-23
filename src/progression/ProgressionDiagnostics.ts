import type { ProgressionService } from "./ProgressionService";
let active: ProgressionService | undefined;
export function bindProgressionDiagnostics(p: ProgressionService): () => void {
  active = p;
  return () => {
    if (active === p) active = undefined;
  };
}
export function progressionReport(): string {
  if (!active) return "No active character progression context.";
  return JSON.stringify(
    {
      level: active.level,
      points: active.points,
      revision: active.revision,
      metrics: active.metrics,
      recentXP: active.events,
      state: active.snapshot(),
    },
    null,
    2,
  );
}
