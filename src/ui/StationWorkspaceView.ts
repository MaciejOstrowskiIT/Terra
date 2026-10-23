import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import { itemRegistry } from "../items/ItemRegistry";
import { recipeRegistry } from "../crafting/RecipeRegistry";
import { fuelRegistry, technologyRegistry } from "../crafting/StationRegistry";
import { itemLevel, itemMaximum } from "../crafting/EquipmentStats";
import { itemIcon } from "./ItemIcons";
import { escapeUI as esc, materialRequirements } from "./WorkspaceParts";

/** Pure markup for the existing station services. Actions remain in StationPanel. */
export function stationWorkspace(
  store: WorldMutationStore,
  id: string,
  tab: string,
  recipeId: string,
  slot: number,
  quantity: number,
  search: string,
): string {
  const view = store.stations.view(id)!;
  const { definition: d, state: state } = view;
  const recipes = recipeRegistry
    .all()
    .filter(
      (r) =>
        r.station === d.id &&
        (d.recipes.includes("*") || d.recipes.includes(r.id)),
    );
  const r = recipes.find((r) => r.id === recipeId),
    a = store.inventory.get(slot);
  const plan = store.stations.equipmentPreview(id, slot, tab === "repair");
  const craftPlan = r
    ? store.stations.preview(id, r.id, quantity)
    : { ok: false, error: "No production recipes at this station." };
  const available = (item: string) => store.crafting.available(item);
  const enough = (costs: readonly { itemId: string; quantity: number }[]) =>
    costs.every((c) => available(c.itemId) >= c.quantity);
  const inStation = (item: string) => store.stations.available(id, item);
  const requirements =
    r?.ingredients.map((c) => ({ ...c, quantity: c.quantity * quantity })) ??
    [];
  const equipment = store.inventory.slots
    .map((a, i) => ({ a, i }))
    .filter((v) => v.a?.durability && v.i !== 36);
  const item = itemRegistry.get(
    tab === "craft" ? (r?.output.itemId ?? "") : (a?.itemId ?? ""),
  );
  const current = a
    ? Math.round(((a.durability ?? 0) / itemMaximum(a)) * 100)
    : 0;
  const repaired = a
    ? Math.min(
        100,
        Math.round(
          (((a.durability ?? 0) + (plan.restore ?? 0)) / itemMaximum(a)) * 100,
        ),
      )
    : 0;
  const upgradeCosts = d.upgradeCosts.map((c) => ({
    ...c,
    quantity: c.quantity * state.level,
  }));
  const fuelInPack = store.inventory.slots.some(
    (a, i) =>
      i < 36 &&
      a &&
      !store.inventory.isLocked(i) &&
      d.fuels.some((f) => fuelRegistry.get(f)?.itemId === a.itemId),
  );
  const detail = `<div class="workspace-item-detail"><span class="workspace-item-art">${item ? itemIcon(item.icon) : "◇"}</span><div><h3>${esc(item?.name ?? "Select an item")}</h3><p>${esc(item?.description ?? "Choose a supported task to get started.")}</p><span class="status-pill">${tab === "craft" ? "Tier " + (r?.stationTier ?? d.tier) : "Level " + itemLevel(a)}</span></div></div>`;
  return `<header class="station-summary"><div><span class="inventory-eyebrow">TIER ${d.tier + state.level - 1} · LEVEL ${state.level} / ${d.maxLevel}</span><h3>${esc(d.name)}</h3></div><span class="station-status status-pill"></span></header>
  <nav role="tablist" aria-label="Station tasks">${["craft", "repair", "upgrade"].map((t) => `<button data-station-action="${t}" role="tab" aria-selected="${tab === t}">${t === "craft" ? "Production" : t === "repair" ? "Repair equipment" : "Improve equipment"}</button>`).join("")}</nav>
  <ol class="station-workflow">${[tab === "craft" ? "Select recipe" : "Select equipment", "Review materials", tab === "craft" && d.fuels.length ? "Supply fuel" : "Preview result", tab === "craft" ? "Queue production" : "Confirm"].map((s, i) => `<li><b>${i + 1}</b><span>${s}</span></li>`).join("")}</ol>
  ${
    tab === "craft"
      ? `<div class="station-production"><div class="station-recipes"><label class="recipe-search">⌕ <input name="station-search" type="search" aria-label="Search station recipes" placeholder="Search recipes…" value="${esc(search)}"></label><div class="recipe-list">${
          recipes
            .filter((r) => r.name.toLowerCase().includes(search))
            .map(
              (r) =>
                `<button class="recipe-card ${r.id === recipeId ? "selected" : ""}" data-station-action="select-recipe" data-recipe="${esc(r.id)}" aria-pressed="${r.id === recipeId}"><span>${itemIcon(itemRegistry.get(r.output.itemId)?.icon ?? "stone")}</span><span><strong>${esc(r.name)}</strong><small>${r.craftTime}s · ${store.stations.recipeLock(r, id) ? "Locked" : "Tier " + (r.stationTier ?? d.tier)}</small></span></button>`,
            )
            .join("") ||
          '<p class="empty-recipes">No matching production recipes.</p>'
        }</div></div><div class="station-operation">${detail}<h4>Required materials <small>In station / needed</small></h4>${materialRequirements(requirements, inStation)}<p class="craft-reason">${esc(craftPlan.ok ? "Ready to queue. Materials and output space will be reserved." : craftPlan.error)}</p><div class="station-actions"><button data-station-action="supply" ${!r || store.stations.recipeLock(r, id) || !requirements.every((c) => available(c.itemId) >= Math.max(0, c.quantity - inStation(c.itemId))) ? "disabled" : ""}>Load missing ingredients</button><label>Quantity <input name="station-quantity" aria-label="Station craft quantity" type="number" min="1" max="10" value="${quantity}"></label><button class="workspace-primary" data-station-action="enqueue" ${craftPlan.ok ? "" : "disabled"}>Craft item × ${quantity}</button></div><small>${r ? ((r.craftTime * quantity) / (d.speed * (1 + (state.level - 1) * 0.15) * store.attributes.crafting)).toFixed(1) + " seconds of active work · fuel pauses excluded" : "This station supports equipment maintenance."}</small></div></div>`
      : `<div class="station-equipment"><label>Selected equipment<select name="station-equipment" aria-label="Equipment to ${tab}">${equipment.map(({ a, i }) => `<option value="${i}" ${i === slot ? "selected" : ""}>${esc(itemRegistry.get(a!.itemId)?.name)} · Lv ${itemLevel(a)} · ${a!.durability}/${itemMaximum(a!)}</option>`).join("") || "<option>No equipment in your inventory</option>"}</select></label>${detail}<div class="equipment-comparison"><div><small>Current</small><strong>${tab === "repair" ? current + "%" : "Level " + itemLevel(a)}</strong><span>${a?.durability ?? 0} / ${a ? itemMaximum(a) : 0} durability</span></div><b>›</b><div><small>After ${tab === "repair" ? "repair" : "upgrade"}</small><strong>${tab === "repair" ? repaired + "%" : "Level " + (plan.level ?? itemLevel(a))}</strong><span>${tab === "repair" ? "Restores " + (plan.restore ?? 0) + " durability" : "Maximum durability " + (plan.maximum ?? "—")}</span></div></div><h4>Required materials <small>In pack / needed</small></h4>${materialRequirements(plan.costs ?? [], available)}<p class="craft-reason">${esc(plan.ok ? (tab === "repair" ? "Repair applies immediately. No fuel or queue is required." : "Upgrade applies immediately. Current durability proportion is preserved.") : (plan.error ?? "Choose equipment."))}</p><button class="workspace-primary" data-station-action="${tab === "repair" ? "repair-item" : "upgrade-item"}" ${plan.ok && enough(plan.costs ?? []) ? "" : "disabled"}>${tab === "repair" ? "Repair item" : "Improve equipment"}</button></div>`
  }
  <section class="station-fuel-panel" ${d.fuels.length ? "" : "hidden"}><div><h4>Production fuel</h4><p class="station-fuel"></p><small>Accepted: ${esc(d.fuels.map((f) => itemRegistry.get(fuelRegistry.get(f)?.itemId ?? "")?.name ?? f).join(", "))}. Used for production, not repairs.</small></div><button data-station-action="fuel" ${fuelInPack ? "" : "disabled"}>+ Add fuel</button></section>
  <div class="station-bottom"><section class="station-queue"><h4>Production queue <small>${view.jobs.length} / 8</small></h4><progress class="station-progress" aria-label="Production progress" max="1" value="${view.progress}"></progress>${view.jobs.map((j, i) => `<div class="station-job"><span>${itemIcon(itemRegistry.get(recipeRegistry.get(j.recipeId)?.output.itemId ?? "")?.icon ?? "stone")}</span><div><strong>${esc(recipeRegistry.get(j.recipeId)?.name ?? j.recipeId)} × ${j.quantity}</strong><small>${i === 0 ? "Processing" : "Queued"}</small></div><button data-station-action="cancel" data-job="${j.id}" aria-label="Cancel station job ${j.id}">×</button></div>`).join("") || '<p class="empty-queue">No work queued. Collect finished items from the output slots.</p>'}</section><details class="station-upgrade"><summary>Technology & station upgrade</summary><p>${technologyRegistry
    .all()
    .map(
      (t) =>
        `${store.stations.state.unlocked.includes(t.id) ? "✓" : "🔒"} ${esc(t.name)}${store.stations.state.unlocked.includes(t.id) ? "" : ": " + esc(store.stations.technologyReason(t.id))}`,
    )
    .join(
      "<br>",
    )}</p>${materialRequirements(upgradeCosts, available)}<button data-station-action="station-upgrade" ${state.level >= d.maxLevel || !enough(upgradeCosts) ? "disabled" : ""}>${state.level >= d.maxLevel ? "Maximum station level" : "Upgrade station to level " + (state.level + 1)}</button></details></div>`;
}
