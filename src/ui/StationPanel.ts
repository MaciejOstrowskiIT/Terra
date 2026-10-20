import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import { recipeRegistry } from "../crafting/RecipeRegistry";
import { stationSlots, type StationService } from "../crafting/StationService";
import { fuelRegistry, technologyRegistry } from "../crafting/StationRegistry";
import { itemRegistry } from "../items/ItemRegistry";
import {
  itemLevel,
  itemMaximum,
  upgradeRule,
} from "../crafting/EquipmentStats";
const esc = (v: unknown) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const costs = (v: readonly { itemId: string; quantity: number }[]) =>
  v
    .map((c) => `${c.quantity} ${itemRegistry.get(c.itemId)?.name ?? c.itemId}`)
    .join(" + ");
/** An extension of ContainerUI, sharing all of its slot interactions and cursor. */
export class StationPanel {
  readonly root = document.createElement("section");
  private id = "";
  private tab = "craft";
  private recipe = "";
  private slot = 0;
  private key = "";
  private quantity = 1;
  private abort = new AbortController();
  constructor(
    private store: WorldMutationStore,
    parent: Element,
    private report: (message: string) => void,
  ) {
    this.root.className = "station-panel";
    this.root.hidden = true;
    parent.append(this.root);
    this.root.addEventListener(
      "change",
      (e) => {
        const t = e.target as HTMLInputElement;
        if (t.name === "station-recipe") {
          if (this.recipe !== t.value) this.quantity = 1;
          this.recipe = t.value;
        }
        if (t.name === "station-quantity")
          this.quantity = Math.max(1, Math.min(10, Number(t.value) || 1));
        if (t.name === "station-equipment") this.slot = Number(t.value);
        this.key = "";
        this.render(this.id);
      },
      { signal: this.abort.signal },
    );
    this.root.addEventListener(
      "click",
      (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>(
          "[data-station-action]",
        );
        if (!b) return;
        const action = b.dataset.stationAction!,
          s = this.store.stations;
        if (["craft", "upgrade", "repair"].includes(action)) {
          this.tab = action;
          this.key = "";
          this.render(this.id);
          return;
        }
        if (action === "fuel") {
          const d = s.definition(this.id)!;
          const slot = this.store.inventory.slots.findIndex(
            (a, i) =>
              i < 36 &&
              a &&
              !this.store.inventory.isLocked(i) &&
              d.fuels.some((f) => fuelRegistry.get(f)?.itemId === a.itemId),
          );
          const result =
            slot < 0
              ? { ok: false, error: "No accepted fuel in the pack." }
              : this.store.buildings.transfer(
                  this.id,
                  "player",
                  slot,
                  "container",
                  stationSlots(d).fuel,
                  1,
                );
          this.report(
            result.ok
              ? "One fuel added."
              : (result.error ?? "Cannot add fuel."),
          );
          this.key = "";
          this.render(this.id);
          return;
        }
        const a = this.store.inventory.get(this.slot),
          result =
            action === "supply"
              ? s.supply(this.id, this.recipe, this.quantity)
              : action === "enqueue"
                ? s.enqueue(this.id, this.recipe, this.quantity)
                : action === "station-upgrade"
                  ? s.upgradeStation(this.id)
                  : action === "cancel"
                    ? s.cancel(this.id, Number(b.dataset.job))
                    : s.improve(
                        this.id,
                        this.slot,
                        a?.uid ?? "",
                        action === "repair-item",
                      );
        if (action === "enqueue" && result.ok) this.quantity = 1;
        this.report(
          result.ok
            ? "Station updated."
            : (result.error ?? "Action unavailable."),
        );
        this.key = "";
        this.render(this.id);
      },
      { signal: this.abort.signal },
    );
  }
  render(id: string): void {
    const view = this.store.stations.view(id);
    this.root.hidden = !view;
    if (!view) {
      this.key = "";
      return;
    }
    if (this.id !== id) {
      this.id = id;
      this.key = "";
      this.tab = "craft";
      this.recipe = "";
      this.quantity = 1;
    }
    const { definition: d, state: s } = view,
      recipes = recipeRegistry
        .all()
        .filter(
          (r) =>
            r.station === d.id &&
            (d.recipes.includes("*") || d.recipes.includes(r.id)),
        );
    if (!recipes.some((r) => r.id === this.recipe)) {
      this.recipe = recipes[0]?.id ?? "";
      this.quantity = 1;
    }
    const equipment = this.store.inventory.slots
      .map((a, i) => ({ a, i }))
      .filter((v) => v.a?.durability && v.i !== 36);
    if (!equipment.some((v) => v.i === this.slot))
      this.slot = equipment[0]?.i ?? 0;
    const key = JSON.stringify([
      id,
      this.tab,
      this.recipe,
      this.slot,
      this.quantity,
      s.level,
      view.status,
      view.jobs,
      this.store.inventory.slots,
      this.store.stations.state.unlocked,
      this.store.buildings.get(id)?.container?.slots,
    ]);
    if (this.key !== key) {
      this.key = key;
      const r = recipeRegistry.get(this.recipe),
        lock = r
          ? this.store.stations.recipeLock(r, id)
          : "No production recipe. Select Upgrade or Repair.",
        a = this.store.inventory.get(this.slot),
        plan = this.store.stations.equipmentPreview(
          id,
          this.slot,
          this.tab === "repair",
        ),
        rule = a ? upgradeRule(a.itemId) : undefined;
      this.root.innerHTML = `<header><h3>${esc(d.name)} <small>TIER ${d.tier + s.level - 1} · LEVEL ${s.level}/${d.maxLevel}</small></h3><p class="station-status"></p><p class="station-fuel"></p>${d.fuels.length ? '<button data-station-action="fuel">Add one fuel from pack</button>' : ""}</header><nav role="tablist" aria-label="Station tasks">${["craft", "upgrade", "repair"].map((t) => `<button data-station-action="${t}" role="tab" aria-selected="${this.tab === t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</nav>
      ${
        this.tab === "craft"
          ? `<label>Production recipe<select name="station-recipe" aria-label="Station recipe">${recipes.map((r) => `<option value="${esc(r.id)}" ${r.id === this.recipe ? "selected" : ""}>${esc(r.name)}${this.store.stations.recipeLock(r, id) ? " · locked" : ""}</option>`).join("")}</select></label><p>${r ? esc(costs(r.ingredients)) + " → " + r.output.quantity + " " + esc(itemRegistry.get(r.output.itemId)?.name) : "No crafting recipes at this station."}</p><p>${esc(lock ?? "Load ingredients into input slots. Outputs appear in output slots.")}</p><label>Quantity <input name="station-quantity" aria-label="Station craft quantity" type="number" min="1" max="10" value="${this.quantity}"></label><div class="station-actions"><button data-station-action="supply" ${!r || lock ? "disabled" : ""}>Load ingredients from pack</button><button data-station-action="enqueue" ${!r || lock ? "disabled" : ""}>Queue craft</button></div>`
          : `<label>Equipment<select name="station-equipment" aria-label="Equipment to ${this.tab}">${equipment.map(({ a, i }) => `<option value="${i}" ${i === this.slot ? "selected" : ""}>${esc(itemRegistry.get(a!.itemId)?.name)} · Lv ${itemLevel(a)} · ${a!.durability}/${itemMaximum(a!)}</option>`).join("")}</select></label><p>${plan.ok ? esc(costs(plan.costs ?? [])) + " → " + (this.tab === "repair" ? `restore ${plan.restore} durability` : `Level ${plan.level}, max durability ${plan.maximum}. Damage +${Math.round((rule?.damage ?? 0) * 100)}%, harvesting +${Math.round((rule?.harvest ?? 0) * 100)}%, armor +${Math.round((rule?.armor ?? 0) * 100)}% per level; current durability proportion preserved.`) : esc(plan.error ?? "Choose equipment.")}</p><button data-station-action="${this.tab === "repair" ? "repair-item" : "upgrade-item"}" ${plan.ok ? "" : "disabled"}>${this.tab === "repair" ? "Repair selected item" : "Upgrade selected item"}</button>`
      }
      <div class="station-queue"><h4>Queue ${view.jobs.length}/8</h4><progress class="station-progress" max="1" value="${view.progress}"></progress>${view.jobs.map((j) => `<div><span>${esc(recipeRegistry.get(j.recipeId)?.name ?? j.recipeId)} × ${j.quantity}</span><button data-station-action="cancel" data-job="${j.id}" aria-label="Cancel station job ${j.id}">Cancel</button></div>`).join("")}</div>
      <details><summary>Technology & station upgrade</summary><p>${technologyRegistry
        .all()
        .map(
          (t) =>
            `${this.store.stations.state.unlocked.includes(t.id) ? "✓" : "🔒"} ${esc(t.name)}${this.store.stations.state.unlocked.includes(t.id) ? "" : ": " + esc(this.store.stations.technologyReason(t.id))}`,
        )
        .join(
          "<br>",
        )}</p><p>Upgrade station: ${esc(costs(d.upgradeCosts.map((c) => ({ ...c, quantity: c.quantity * s.level }))))}</p><button data-station-action="station-upgrade" ${s.level >= d.maxLevel ? "disabled" : ""}>Upgrade station to level ${s.level + 1}</button></details>`;
    }
    this.root.querySelector(".station-status")!.textContent =
      `${view.status} · ${Math.round(view.progress * 100)}%`;
    this.root.querySelector(".station-fuel")!.textContent = d.fuels.length
      ? `${Math.round(s.temperature)} °C · ${(s.burnLeft / (s.burnRate ?? 1)).toFixed(1)} s of fuel · fuel goes in slot ${stationSlots(d).fuel + 1}`
      : "No fuel required";
    (
      this.root.querySelector(".station-progress") as HTMLProgressElement
    ).value = view.progress;
  }
  dispose(): void {
    this.abort.abort();
    this.root.remove();
  }
}
