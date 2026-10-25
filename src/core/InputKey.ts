/** Some Android keyboard covers expose key but leave the physical code unidentified. */
export function gameKeyCode(
  event: Pick<KeyboardEvent, "code" | "key" | "location">,
): string {
  if (event.code && event.code !== "Unidentified") return event.code;
  if (/^[a-z]$/i.test(event.key)) return `Key${event.key.toUpperCase()}`;
  if (/^[0-9]$/.test(event.key))
    return `${event.location === 3 ? "Numpad" : "Digit"}${event.key}`;
  if (["Shift", "Control", "Alt", "Meta"].includes(event.key))
    return `${event.key}${event.location === 2 ? "Right" : "Left"}`;
  if (event.key === " " || event.key === "Spacebar") return "Space";
  if (event.key === "=" || event.key === "+")
    return event.location === 3 ? "NumpadAdd" : "Equal";
  if (event.key === "-" || event.key === "_")
    return event.location === 3 ? "NumpadSubtract" : "Minus";
  return event.key;
}
