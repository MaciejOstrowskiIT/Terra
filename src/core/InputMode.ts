export type InputMode = "auto" | "touch" | "hybrid" | "mouse";
export function isInputMode(value: unknown): value is InputMode {
  return (
    value === "auto" ||
    value === "touch" ||
    value === "hybrid" ||
    value === "mouse"
  );
}
/** Hybrid retains finger look/attack while the existing controller reads WASD. */
export function touchEnabled(mode: InputMode, coarse: boolean): boolean {
  return mode === "touch" || mode === "hybrid" || (mode === "auto" && coarse);
}
