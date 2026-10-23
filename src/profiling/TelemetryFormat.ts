// Reuse ICU formatters: Number.toLocaleString with options constructs one per cell.
const formatters = new Map<number, Intl.NumberFormat>();
export function telemetryNumber(
  value: number | null | undefined,
  digits = 2,
): string {
  if (value == null) return "N/A";
  let formatter = formatters.get(digits);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en", { maximumFractionDigits: digits });
    formatters.set(digits, formatter);
  }
  return formatter.format(value);
}
