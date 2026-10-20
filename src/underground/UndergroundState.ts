import type { BuildingState } from "../building/BuildingTypes";
import { CAVE_REGION_SIZE, type UndergroundState } from "./CaveTypes";
/** Old bases reserve their macroregion and a margin before any new surface opening is allowed. */
export function restoreUnderground(
  raw: unknown,
  buildings: BuildingState,
): UndergroundState {
  const v = raw as Partial<UndergroundState> | undefined;
  if (v && v.version !== 1)
    throw new Error(
      "Unsupported cave generator version. Saved world was left untouched.",
    );
  const blocked = new Set<string>();
  if (v) {
    for (const key of Array.isArray(v.blockedRegions) ? v.blockedRegions : [])
      if (typeof key === "string" && /^-?\d+,-?\d+$/.test(key))
        blocked.add(key);
  } else
    for (const p of buildings.pieces)
      for (
        let z = Math.floor((p.position[2] - 48) / CAVE_REGION_SIZE);
        z <= Math.floor((p.position[2] + 48) / CAVE_REGION_SIZE);
        z++
      )
        for (
          let x = Math.floor((p.position[0] - 48) / CAVE_REGION_SIZE);
          x <= Math.floor((p.position[0] + 48) / CAVE_REGION_SIZE);
          x++
        )
          blocked.add(`${x},${z}`);
  const containers: Record<string, string> = {};
  if (v?.containers && typeof v.containers === "object")
    for (const [key, id] of Object.entries(v.containers))
      if (key.startsWith("c1:") && typeof id === "string") containers[key] = id;
  // Existing structures reserve their region before the entrance-only upgrade.
  // The graph, ores and dungeon containers keep their original c1 IDs.
  const legacy = new Set<string>(
    Array.isArray(v?.legacyEntranceRegions)
      ? v.legacyEntranceRegions.filter(
          (k) => typeof k === "string" && /^-?\d+,-?\d+$/.test(k),
        )
      : [],
  );
  const dungeonContainers = new Set(Object.values(containers));
  if (v && v.entranceVersion !== 2)
    for (const p of buildings.pieces)
      if (
        p.type !== "torch" &&
        p.type !== "loot-bag" &&
        !dungeonContainers.has(p.id)
      )
        for (
          let z = Math.floor((p.position[2] - 64) / 512);
          z <= Math.floor((p.position[2] + 64) / 512);
          z++
        )
          for (
            let x = Math.floor((p.position[0] - 64) / 512);
            x <= Math.floor((p.position[0] + 64) / 512);
            x++
          )
            legacy.add(`${x},${z}`);
  return {
    version: 1,
    entranceVersion: 2,
    legacyEntranceRegions: [...legacy].sort(),
    blockedRegions: [...blocked].sort(),
    activatedRegions: Array.isArray(v?.activatedRegions)
      ? [
          ...new Set(
            v.activatedRegions.filter(
              (k) => typeof k === "string" && /^-?\d+,-?\d+$/.test(k),
            ),
          ),
        ]
      : [],
    containers,
  };
}
