import type { CaveBiome } from "./CaveTypes";
export function caveBiome(
  temperature: number,
  depth: number,
  geology: number,
): CaveBiome {
  return temperature < 3 && depth < 48
    ? "Frozen Caves"
    : depth > 35 || geology > 0.82
      ? "Deep Mineral Caves"
      : "Limestone Caves";
}
export const caveColors: Record<CaveBiome, [number, number, number]> = {
  "Limestone Caves": [0.31, 0.265, 0.21],
  "Frozen Caves": [0.34, 0.51, 0.62],
  "Deep Mineral Caves": [0.115, 0.135, 0.16],
};
export const caveTemperatures: Record<CaveBiome, number> = {
  "Limestone Caves": 10,
  "Frozen Caves": -9,
  "Deep Mineral Caves": 15,
};
export function caveTint(
  temperature: number,
  depth: number,
  geology: number,
): [number, number, number] {
  const t = Math.max(
      0,
      Math.min(1, (depth - 27) / 17 + (geology > 0.82 ? 0.4 : 0)),
    ),
    base = caveColors[temperature < 3 ? "Frozen Caves" : "Limestone Caves"],
    deep = caveColors["Deep Mineral Caves"];
  return base.map((c, i) => c + (deep[i] - c) * t) as [number, number, number];
}
