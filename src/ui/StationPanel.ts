import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import { recipeRegistry } from "../crafting/RecipeRegistry";
import { stationSlots } from "../crafting/StationService";
import { fuelRegistry } from "../crafting/StationRegistry";
import { stationWorkspace } from "./StationWorkspaceView";
/** An extension of ContainerUI, sharing all of its slot interactions and cursor. */
export class StationPanel {
  readonly root = document.createElement("section");
  private id = "";
  private tab = "craft";
  private recipe = "";
  private slot = 0;
  private key = "";
  private quantity = 1;
  private search = "";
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
      "input",
      (e) => {
        const t = e.target as HTMLInputElement;
        if (t.name !== "station-search") return;
        this.search = t.value.toLowerCase();
        this.key = "";
        this.render(this.id);
      },
      { signal: this.abort.signal },
    );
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
        if (action === "select-recipe") {
          if (this.recipe !== b.dataset.recipe) this.quantity = 1;
          this.recipe = b.dataset.recipe!;
          this.key = "";
          this.render(this.id);
          return;
        }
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
      this.tab = view.definition.model === "repair" ? "repair" : "craft";
      this.recipe = "";
      this.quantity = 1;
      this.search = "";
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
      this.search,
      s.level,
      view.status,
      view.jobs.map((j) => [j.id, j.recipeId, j.quantity]),
      this.store.inventory.slots,
      this.store.stations.state.unlocked,
      this.store.buildings.get(id)?.container?.slots,
    ]);
    if (this.key !== key) {
      this.key = key;
      const active = document.activeElement as HTMLInputElement | null;
      const focusName = active && this.root.contains(active) ? active.name : "";
      const focusAction =
        active && this.root.contains(active)
          ? active.dataset.stationAction
          : undefined;
      const focusRecipe = active?.dataset.recipe;
      const selection =
        focusName === "station-search" ? active?.selectionStart : null;
      const open = this.root.querySelector("details")?.open ?? false;
      this.root.innerHTML = stationWorkspace(
        this.store,
        id,
        this.tab,
        this.recipe,
        this.slot,
        this.quantity,
        this.search,
      );
      this.root.querySelector("details")!.open = open;
      if (focusName) {
        const replacement = this.root.querySelector<HTMLInputElement>(
          `[name="${focusName}"]`,
        );
        replacement?.focus({ preventScroll: true });
        if (selection != null && replacement?.type === "search")
          replacement.setSelectionRange(selection, selection);
      } else if (focusAction) {
        const replacement = [
          ...this.root.querySelectorAll<HTMLButtonElement>(
            "[data-station-action]",
          ),
        ].find(
          (b) =>
            b.dataset.stationAction === focusAction &&
            b.dataset.recipe === focusRecipe &&
            !b.disabled,
        );
        (
          replacement ??
          this.root.querySelector<HTMLButtonElement>(
            '[data-station-action="' + this.tab + '"]',
          )
        )?.focus({ preventScroll: true });
      }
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
