import type { WorldMutationStore } from "../../../../persistence/WorldMutationStore";
import { itemRegistry } from "../../../../items/ItemRegistry";
import { recipeRegistry } from "../../../../crafting/RecipeRegistry";
import {
  fuelRegistry,
  technologyRegistry,
} from "../../../../crafting/StationRegistry";
import { itemLevel, itemMaximum } from "../../../../crafting/EquipmentStats";

export function createStationView(
  store: WorldMutationStore,
  id: string,
  tab: string,
  recipeId: string,
  slot: number,
  quantity: number,
  search: string,
) {
  const view = store.stations.view(id);
  if (!view) return null;
  const { definition: d, state } = view;
  const recipes = recipeRegistry
    .all()
    .filter(
      (r) =>
        r.station === d.id &&
        (d.recipes.includes("*") || d.recipes.includes(r.id)),
    );
  const recipe = recipes.find((r) => r.id === recipeId);
  const equipment = store.inventory.get(slot);
  const plan = store.stations.equipmentPreview(id, slot, tab === "repair");
  const craftPlan = recipe
    ? store.stations.preview(id, recipe.id, quantity)
    : { ok: false, error: "No production recipes at this station." };
  const available = (item: string) => store.crafting.available(item);
  const inStation = (item: string) => store.stations.available(id, item);
  const materials = (
    costs: readonly { itemId: string; quantity: number }[],
    count: (id: string) => number,
  ) =>
    costs.map((c) => ({
      id: c.itemId,
      name: itemRegistry.get(c.itemId)?.name ?? c.itemId,
      icon: itemRegistry.get(c.itemId)?.icon ?? "unknown",
      have: count(c.itemId),
      need: c.quantity,
    }));
  const requirements =
    recipe?.ingredients.map((c) => ({
      ...c,
      quantity: c.quantity * quantity,
    })) ?? [];
  const upgradeCosts = d.upgradeCosts.map((c) => ({
    ...c,
    quantity: c.quantity * state.level,
  }));
  const enough = (costs: readonly { itemId: string; quantity: number }[]) =>
    costs.every((c) => available(c.itemId) >= c.quantity);
  const item = itemRegistry.get(
    tab === "craft" ? (recipe?.output.itemId ?? "") : (equipment?.itemId ?? ""),
  );
  const maximum = equipment ? itemMaximum(equipment) : 0;
  return {
    id,
    tab,
    slot,
    quantity,
    search,
    recipeId,
    name: d.name,
    tier: d.tier + state.level - 1,
    level: state.level,
    maxLevel: d.maxLevel,
    recipes: recipes
      .filter((r) => r.name.toLowerCase().includes(search))
      .map((r) => ({
        id: r.id,
        name: r.name,
        icon: itemRegistry.get(r.output.itemId)?.icon ?? "unknown",
        seconds: r.craftTime,
        requirement: store.stations.recipeLock(r, id)
          ? "Locked"
          : `Tier ${r.stationTier ?? d.tier}`,
      })),
    item: {
      name: item?.name ?? "Select an item",
      description:
        item?.description ?? "Choose a supported task to get started.",
      icon: item?.icon ?? "unknown",
      badge:
        tab === "craft"
          ? `Tier ${recipe?.stationTier ?? d.tier}`
          : `Level ${itemLevel(equipment)}`,
    },
    materials: materials(
      tab === "craft" ? requirements : (plan.costs ?? []),
      tab === "craft" ? inStation : available,
    ),
    canSupply:
      !!recipe &&
      !store.stations.recipeLock(recipe, id) &&
      requirements.every(
        (c) =>
          available(c.itemId) >= Math.max(0, c.quantity - inStation(c.itemId)),
      ),
    canCraft: craftPlan.ok,
    craftReason: craftPlan.ok
      ? "Ready to queue. Materials and output space will be reserved."
      : craftPlan.error,
    duration: recipe
      ? `${((recipe.craftTime * quantity) / (d.speed * (1 + (state.level - 1) * 0.15) * store.attributes.crafting)).toFixed(1)} seconds of active work · fuel pauses excluded`
      : "This station supports equipment maintenance.",
    equipment: store.inventory.slots
      .map((a, i) => ({ a, i }))
      .filter((v) => v.a?.durability && v.i !== 36)
      .map(({ a, i }) => ({
        slot: i,
        label: `${itemRegistry.get(a!.itemId)?.name} · Lv ${itemLevel(a)} · ${a!.durability}/${itemMaximum(a!)}`,
      })),
    current:
      tab === "repair"
        ? `${maximum > 0 ? Math.round(((equipment?.durability ?? 0) / maximum) * 100) : 0}%`
        : `Level ${itemLevel(equipment)}`,
    currentDurability: `${equipment?.durability ?? 0} / ${maximum} durability`,
    after:
      tab === "repair"
        ? `${maximum > 0 ? Math.min(100, Math.round((((equipment?.durability ?? 0) + (plan.restore ?? 0)) / maximum) * 100)) : 0}%`
        : `Level ${plan.level ?? itemLevel(equipment)}`,
    afterDescription:
      tab === "repair"
        ? `Restores ${plan.restore ?? 0} durability`
        : `Maximum durability ${plan.maximum ?? "—"}`,
    canImprove: plan.ok && enough(plan.costs ?? []),
    improvementReason: plan.ok
      ? tab === "repair"
        ? "Repair applies immediately. No fuel or queue is required."
        : "Upgrade applies immediately. Current durability proportion is preserved."
      : (plan.error ?? "Choose equipment."),
    hasFuel: !!d.fuels.length,
    acceptedFuel: d.fuels
      .map(
        (f) => itemRegistry.get(fuelRegistry.get(f)?.itemId ?? "")?.name ?? f,
      )
      .join(", "),
    fuelInPack: store.inventory.slots.some(
      (a, i) =>
        i < 36 &&
        a &&
        !store.inventory.isLocked(i) &&
        d.fuels.some((f) => fuelRegistry.get(f)?.itemId === a.itemId),
    ),
    jobs: view.jobs.map((j, i) => ({
      id: j.id,
      name: recipeRegistry.get(j.recipeId)?.name ?? j.recipeId,
      quantity: j.quantity,
      icon:
        itemRegistry.get(recipeRegistry.get(j.recipeId)?.output.itemId ?? "")
          ?.icon ?? "unknown",
      status: i === 0 ? "Processing" : "Queued",
    })),
    technologies: technologyRegistry.all().map((t) => ({
      id: t.id,
      label: `${store.stations.state.unlocked.includes(t.id) ? "✓" : "🔒"} ${t.name}${store.stations.state.unlocked.includes(t.id) ? "" : `: ${store.stations.technologyReason(t.id)}`}`,
    })),
    upgradeMaterials: materials(upgradeCosts, available),
    canUpgrade: state.level < d.maxLevel && enough(upgradeCosts),
  };
}
export type StationView = NonNullable<ReturnType<typeof createStationView>>;
export interface StationLiveView {
  status: string;
  fuel: string;
  progress: number;
}
