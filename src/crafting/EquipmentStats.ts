import type { ItemInstance } from "../items/ItemInstance";
import { itemRegistry, type ItemDefinition } from "../items/ItemRegistry";
import { upgradeRegistry } from "./StationRegistry";
export const itemLevel = (
  a: Pick<ItemInstance, "metadata"> | null | undefined,
) =>
  Math.max(
    1,
    Math.min(
      4,
      Number.isInteger(a?.metadata?.upgradeLevel)
        ? Number(a!.metadata!.upgradeLevel)
        : 1,
    ),
  );
export const upgradeRule = (id: string) =>
  upgradeRegistry.all().find((r) => r.items.includes(id));
export function itemMaximum(
  a: Pick<ItemInstance, "itemId" | "metadata">,
): number {
  const d = itemRegistry.get(a.itemId);
  return Math.round(
    (d?.durability ?? 0) *
      (1 + (upgradeRule(a.itemId)?.durability ?? 0) * (itemLevel(a) - 1)),
  );
}
export function effectiveItem(
  a: ItemInstance | null | undefined,
): ItemDefinition {
  const d =
      itemRegistry.get(a?.itemId ?? "hands") ?? itemRegistry.get("hands")!,
    r = upgradeRule(d.id),
    n = itemLevel(a) - 1;
  if (!n || !r) return d;
  return {
    ...d,
    durability: a ? itemMaximum(a) : d.durability,
    damage: d.damage
      ? {
          tree: d.damage.tree * (1 + n * r.harvest),
          rock: d.damage.rock * (1 + n * r.harvest),
          bush: d.damage.bush * (1 + n * r.harvest),
        }
      : undefined,
    armor: d.armor
      ? {
          ...d.armor,
          mitigation: {
            blunt: Math.min(0.8, d.armor.mitigation.blunt * (1 + n * r.armor)),
            slashing: Math.min(
              0.8,
              d.armor.mitigation.slashing * (1 + n * r.armor),
            ),
            piercing: Math.min(
              0.8,
              d.armor.mitigation.piercing * (1 + n * r.armor),
            ),
          },
        }
      : undefined,
  };
}
