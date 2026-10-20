import { buildingRegistry } from "./BuildingRegistry";
import type { PlacedBuilding } from "./BuildingTypes";
/** Directed, explicit support links. Cycles without a terrain root are unsupported. */
export function supportedStructures(
  pieces: ReadonlyMap<string, PlacedBuilding>,
  excluded: ReadonlySet<string> = new Set(),
): Set<string> {
  const supported = new Set<string>(),
    children = new Map<string, string[]>(),
    queue: string[] = [];
  for (const p of pieces.values()) {
    if (excluded.has(p.id)) continue;
    if (p.grounded && buildingRegistry.get(p.type)?.terrain) {
      supported.add(p.id);
      queue.push(p.id);
    }
    for (const parent of p.supportIds) {
      const list = children.get(parent) ?? [];
      list.push(p.id);
      children.set(parent, list);
    }
  }
  for (let i = 0; i < queue.length; i++)
    for (const id of children.get(queue[i]) ?? [])
      if (!excluded.has(id) && !supported.has(id)) {
        supported.add(id);
        queue.push(id);
      }
  return supported;
}
