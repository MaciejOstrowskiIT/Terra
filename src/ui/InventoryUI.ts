import {
  itemMaximum,
  itemLevel,
  effectiveItem,
} from "../crafting/EquipmentStats";
import { stationRegistry } from "../crafting/StationRegistry";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import {
  CURSOR_SLOT,
  type OperationResult,
} from "../inventory/InventoryService";
import { ITEMS } from "../items/ItemRegistry";
import { recipeRegistry } from "../crafting/RecipeRegistry";
import { itemIcon } from "./ItemIcons";
export class InventoryUI {
  readonly root = document.createElement("section");
  isOpen = false;
  onUse: (slot: number) => void = () => {};
  private abort = new AbortController();
  private selected = 0;
  private origin: number | undefined;
  private recipe = "stone-axe";
  private category = "all";
  private search = "";
  private quantity = 1;
  private revision = -1;
  private craftRevision = -1;
  private elapsed = 0;
  private draggedUntil = 0;
  private dragSource: {
    slot: number;
    uid: string;
  } | null = null;
  private tooltip = document.createElement("div");
  private cursor = document.createElement("div");
  private pendingDrop: {
    slot: number;
    uid: string;
    quantity: number;
  } | null = null;
  constructor(
    private store: WorldMutationStore,
    private onClose: () => void,
  ) {
    this.root.id = "inventory-screen";
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", "Inventory and crafting");
    this.root.innerHTML = `<div class="inventory-shell">
      <header class="inventory-header"><div><span class="inventory-eyebrow">TERRA / SURVIVAL FIELD KIT</span><h1>Pack & prepare<span>.</span></h1></div><button class="inventory-close" aria-label="Close inventory">Close <kbd>TAB</kbd> ×</button></header>
      <div class="inventory-body"><section class="pack-column" aria-label="Backpack">
        <div class="inventory-section-heading"><h2>Inventory <span>30 SLOTS</span></h2><span id="pack-capacity"></span></div>
        <div id="inventory-grid" class="inventory-grid" role="group" aria-label="Main inventory slots"></div>
        <div class="inventory-section-heading hotbar-heading"><h2>Quick access <span>1 — 6</span></h2><span>Selected slot equips your tool</span></div>
        <div id="inventory-hotbar" class="inventory-grid" role="group" aria-label="Inventory hotbar"></div>
        <div class="inventory-section-heading"><h2>Armor <span>HEAD / CHEST / LEGS</span></h2><span id="armor-defense"></span></div><div id="inventory-armor" class="inventory-grid" role="group" aria-label="Armor equipment slots"></div>
        <div id="selected-item-details" class="selected-item-details"></div>
        <div class="item-actions"><label>Amount <input id="transfer-quantity" type="number" min="1" max="200" value="1" aria-label="Transfer quantity"></label><button id="take-amount">Take amount</button><button id="equip-item">Equip / quick move</button><button id="use-item">Use item</button><button id="drop-item" class="danger-action">Drop…</button></div>
        <button id="recover-supplies" hidden>Recover migrated supplies</button>
      </section><section class="craft-column" aria-label="Crafting">
        <div class="inventory-section-heading"><h2>Crafting <span>BY HAND</span></h2><span>Make the next step.</span></div>
        <label class="recipe-search"><span>⌕</span><input id="recipe-search" type="search" placeholder="Find a recipe…" aria-label="Search recipes"></label>
        <div class="craft-categories" role="tablist" aria-label="Crafting categories">${[
          ["all", "All"],
          ["tools", "Tools"],
          ["armor", "Armor"],
          ["camp", "Camp"],
          ["materials", "Materials"],
        ]
          .map(
            ([id, name]) =>
              `<button role="tab" data-category="${id}" aria-selected="${id === "all"}">${name}</button>`,
          )
          .join("")}</div>
        <div id="recipe-list" class="recipe-list"></div>
        <div id="recipe-information" class="recipe-information"></div>
        <div class="craft-order"><label>Quantity <input id="craft-quantity" type="number" min="1" max="10" value="1" aria-label="Craft quantity"></label><button id="craft-button">Craft item <span>↗</span></button></div>
        <p id="craft-reason" class="craft-reason"></p>
        <div class="inventory-section-heading queue-heading"><h2>Crafting queue <span id="queue-count">0 / 8</span></h2></div><div id="craft-queue" class="craft-queue"></div>
      </section></div>
      <footer class="inventory-footer"><p><b>LMB</b> pick / place · <b>RMB</b> split / place one · <b>SHIFT + click</b> quick move · drag to move</p><span id="inventory-notice" role="status" aria-live="polite">Your next journey starts here.</span></footer>
      <div id="drop-confirmation" class="drop-confirmation" role="alertdialog" aria-label="Confirm item drop" hidden><div><h2>Leave this item behind?</h2><p id="drop-description"></p><p>It will be removed permanently. World drops arrive in a later stage.</p><button id="cancel-drop">Keep item</button><button id="confirm-drop" class="danger-action">Remove item</button></div></div>
    </div>`;
    this.root
      .querySelector(".craft-order")!
      .append(this.root.querySelector("#craft-reason")!);
    for (const i of [...Array.from({ length: 36 }, (_, i) => i), 37, 38, 39]) {
      const b = document.createElement("button");
      b.className = "inventory-slot";
      b.dataset.slot = String(i);
      b.type = "button";
      b.innerHTML =
        '<span class="inventory-slot-key"></span><span class="inventory-item-icon"></span><span class="inventory-item-quantity"></span><span class="inventory-item-durability"></span><span class="slot-reserved">RESERVED</span>';
      this.root
        .querySelector(
          i >= 37
            ? "#inventory-armor"
            : i < 30
              ? "#inventory-grid"
              : "#inventory-hotbar",
        )!
        .append(b);
    }
    this.tooltip.id = "item-tooltip";
    this.tooltip.hidden = true;
    this.tooltip.setAttribute("role", "tooltip");
    this.cursor.id = "cursor-item";
    this.cursor.hidden = true;
    document.body.append(this.root, this.tooltip, this.cursor);
    const opts = { signal: this.abort.signal };
    this.root
      .querySelector(".inventory-close")!
      .addEventListener("click", () => this.onClose(), opts);
    this.root.addEventListener(
      "click",
      (event) => {
        const target = event.target as HTMLElement,
          slot = target.closest<HTMLElement>("[data-slot]");
        if (slot && performance.now() > this.draggedUntil) {
          const i = Number(slot.dataset.slot);
          this.selected = i;
          const held = this.store.inventory.get(CURSOR_SLOT);
          if ((event as MouseEvent).shiftKey) {
            if (held) this.message("Place the held stack first.");
            else this.perform(this.store.inventory.quickTransfer(i));
          } else if (held)
            this.perform(this.store.inventory.move(CURSOR_SLOT, i));
          else if (this.store.inventory.get(i)) {
            this.origin = i;
            this.perform(this.store.inventory.move(i, CURSOR_SLOT));
          } else this.render();
          return;
        }
        const recipe = target.closest<HTMLElement>("[data-recipe]");
        if (recipe) {
          if (this.recipe !== recipe.dataset.recipe) this.resetCraftQuantity();
          this.recipe = recipe.dataset.recipe!;
          this.renderCrafting();
          return;
        }
        const category = target.closest<HTMLElement>("[data-category]");
        if (category) {
          this.category = category.dataset.category!;
          this.renderCrafting();
          return;
        }
        const cancel = target.closest<HTMLElement>("[data-cancel-job]");
        if (cancel)
          this.perform(
            this.store.crafting.cancel(Number(cancel.dataset.cancelJob)),
            "Craft canceled. Ingredients released.",
          );
      },
      opts,
    );
    this.root.addEventListener(
      "contextmenu",
      (event) => {
        const slot = (event.target as HTMLElement).closest<HTMLElement>(
          "[data-slot]",
        );
        if (!slot) return;
        event.preventDefault();
        const i = Number(slot.dataset.slot);
        this.selected = i;
        if (this.store.inventory.get(CURSOR_SLOT))
          this.perform(this.store.inventory.move(CURSOR_SLOT, i, 1));
        else {
          const a = this.store.inventory.get(i);
          if (a) {
            this.origin = i;
            this.perform(
              this.store.inventory.move(
                i,
                CURSOR_SLOT,
                Math.ceil(a.quantity / 2),
              ),
            );
          }
        }
      },
      opts,
    );
    let dragPress: {
      slot: number;
      uid: string;
      x: number;
      y: number;
    } | null = null;
    this.root.addEventListener(
      "pointerdown",
      (event) => {
        const slot = (event.target as HTMLElement).closest<HTMLElement>(
          "[data-slot]",
        );
        if (
          event.button !== 0 ||
          event.shiftKey ||
          !slot ||
          this.store.inventory.get(CURSOR_SLOT)
        )
          return;
        const i = Number(slot.dataset.slot),
          a = this.store.inventory.get(i);
        if (a && !this.store.inventory.isLocked(i))
          dragPress = {
            slot: i,
            uid: a.uid,
            x: event.clientX,
            y: event.clientY,
          };
      },
      opts,
    );
    this.root.addEventListener(
      "pointermove",
      (event) => {
        if (
          !dragPress ||
          !(event.buttons & 1) ||
          Math.hypot(event.clientX - dragPress.x, event.clientY - dragPress.y) <
            7
        )
          return;
        this.dragSource = { slot: dragPress.slot, uid: dragPress.uid };
        this.draggedUntil = performance.now() + 150;
        this.tooltip.hidden = true;
        const a = this.store.inventory.get(dragPress.slot);
        if (a) {
          this.cursor.hidden = false;
          this.cursor.innerHTML = `${itemIcon(ITEMS[a.itemId].icon)}<b>${a.quantity}</b>`;
        }
        this.root.classList.add("dragging-item");
      },
      opts,
    );
    document.addEventListener(
      "pointerup",
      (event) => {
        const to = (event.target as HTMLElement).closest<HTMLElement>(
          "#inventory-screen [data-slot]",
        );
        if (this.dragSource) {
          if (to && Number(to.dataset.slot) !== this.dragSource.slot)
            this.perform(
              this.store.inventory.move(
                this.dragSource.slot,
                Number(to.dataset.slot),
                undefined,
                this.dragSource.uid,
              ),
            );
          this.draggedUntil = performance.now() + 150;
        }
        this.dragSource = null;
        dragPress = null;
        this.root.classList.remove("dragging-item");
        if (!this.store.inventory.get(CURSOR_SLOT)) this.cursor.hidden = true;
      },
      opts,
    );
    document.addEventListener(
      "pointercancel",
      () => {
        this.dragSource = null;
        dragPress = null;
        this.root.classList.remove("dragging-item");
        this.cursor.hidden = true;
      },
      opts,
    );
    this.root.addEventListener(
      "pointermove",
      (event) => {
        this.cursor.style.transform = `translate(${event.clientX + 16}px,${event.clientY + 16}px)`;
      },
      opts,
    );
    this.root.addEventListener(
      "pointerover",
      (event) => {
        const slot = (event.target as HTMLElement).closest<HTMLElement>(
          "[data-slot]",
        );
        if (slot) this.showTooltip(slot);
      },
      opts,
    );
    this.root.addEventListener(
      "pointerout",
      (event) => {
        if ((event.target as HTMLElement).closest("[data-slot]"))
          this.tooltip.hidden = true;
      },
      opts,
    );
    this.root.querySelector("#recipe-search")!.addEventListener(
      "input",
      (e) => {
        this.search = (e.target as HTMLInputElement).value.toLowerCase();
        this.renderCrafting();
      },
      opts,
    );
    this.root.querySelector("#craft-quantity")!.addEventListener(
      "input",
      (e) => {
        this.quantity = Number((e.target as HTMLInputElement).value);
        this.renderCrafting();
      },
      opts,
    );
    this.root.querySelector("#craft-button")!.addEventListener(
      "click",
      () => {
        const result = this.store.crafting.enqueue(this.recipe, this.quantity);
        if (result.ok) this.resetCraftQuantity();
        this.perform(
          result,
          "Added to crafting queue. Ingredients and output space reserved.",
        );
      },
      opts,
    );
    this.root.querySelector("#take-amount")!.addEventListener(
      "click",
      () => {
        if (this.store.inventory.get(CURSOR_SLOT)) {
          this.message("Place the held stack first.");
          return;
        }
        this.origin = this.selected;
        this.perform(
          this.store.inventory.move(
            this.selected,
            CURSOR_SLOT,
            Number(this.input("transfer-quantity").value),
          ),
        );
      },
      opts,
    );
    this.root.querySelector("#equip-item")!.addEventListener(
      "click",
      () => {
        const slot = this.store.inventory.get(CURSOR_SLOT)
            ? CURSOR_SLOT
            : this.selected,
          a = this.store.inventory.get(slot);
        if (!a) return;
        const armor = ITEMS[a.itemId].armor;
        if (armor) {
          const to = 37 + ["head", "chest", "legs"].indexOf(armor.slot);
          this.perform(
            slot === to
              ? this.store.inventory.quickTransfer(slot, a.uid)
              : this.store.inventory.move(slot, to, undefined, a.uid),
            slot === to ? "Armor removed." : "Armor equipped.",
          );
          return;
        }
        if (slot >= 30 && slot < 36) {
          this.store.selectSlot(slot - 30);
          this.message(`${ITEMS[a.itemId].name} selected.`);
          return;
        }
        let result: OperationResult;
        if (slot === CURSOR_SLOT) {
          const to = [30, 31, 32, 33, 34, 35].find(
            (i) =>
              !this.store.inventory.get(i) && !this.store.inventory.isLocked(i),
          );
          result =
            to === undefined
              ? { ok: false, error: "Hotbar full." }
              : this.store.inventory.move(slot, to);
        } else result = this.store.inventory.quickTransfer(slot, a.uid);
        if (result.ok) {
          const to = [30, 31, 32, 33, 34, 35].find(
            (i) => this.store.inventory.get(i)?.uid === a.uid,
          );
          if (to !== undefined) this.store.selectSlot(to - 30);
        }
        this.perform(result);
      },
      opts,
    );
    this.root
      .querySelector("#use-item")!
      .addEventListener(
        "click",
        () =>
          this.onUse(
            this.store.inventory.get(CURSOR_SLOT) ? CURSOR_SLOT : this.selected,
          ),
        opts,
      );
    this.root.querySelector("#drop-item")!.addEventListener(
      "click",
      () => {
        const slot = this.store.inventory.get(CURSOR_SLOT)
            ? CURSOR_SLOT
            : this.selected,
          a = this.store.inventory.get(slot);
        if (!a) {
          this.message("Choose an item first.");
          return;
        }
        if (this.store.inventory.isLocked(slot)) {
          this.message("Cancel the craft before dropping a reserved item.");
          return;
        }
        this.pendingDrop = { slot, uid: a.uid, quantity: a.quantity };
        this.text(
          "drop-description",
          `${a.quantity} × ${ITEMS[a.itemId].name}`,
        );
        this.element("drop-confirmation").hidden = false;
      },
      opts,
    );
    this.root
      .querySelector("#cancel-drop")!
      .addEventListener("click", () => this.dismissDrop(), opts);
    this.root.querySelector("#confirm-drop")!.addEventListener(
      "click",
      () => {
        if (this.pendingDrop) {
          const d = this.pendingDrop;
          this.perform(
            this.store.inventory.drop(d.slot, d.quantity, d.uid),
            "Item removed.",
          );
          void this.store.flush().catch(() => {});
        }
        this.dismissDrop();
      },
      opts,
    );
    this.root
      .querySelector("#recover-supplies")!
      .addEventListener(
        "click",
        () =>
          this.perform(
            this.store.inventory.recover(),
            "Recovered saved supplies that fit in your pack.",
          ),
        opts,
      );
    document.addEventListener(
      "keydown",
      (e) => {
        if (!this.isOpen) return;
        if (
          /^(Digit|Numpad)[1-6]$/.test(e.code) &&
          !(e.target instanceof HTMLInputElement)
        ) {
          e.preventDefault();
          this.store.selectSlot(Number(e.code.slice(-1)) - 1);
        }
        if (e.code === "Escape" && this.pendingDrop) {
          e.stopImmediatePropagation();
          this.dismissDrop();
        }
      },
      { ...opts, capture: true },
    );
  }
  show(): void {
    this.isOpen = true;
    this.root.hidden = false;
    document.body.classList.add("inventory-open");
    this.root
      .querySelector(".inventory-close")!
      .scrollIntoView({ block: "nearest" });
    this.render();
    (this.root.querySelector(".inventory-close") as HTMLButtonElement).focus({
      preventScroll: true,
    });
  }
  hide(force = false): boolean {
    if (force) this.dismissDrop();
    if (this.pendingDrop) {
      this.dismissDrop();
      return false;
    }
    const result = this.store.inventory.returnCursor(this.origin);
    if (!result.ok) {
      this.message(result.error!);
      return false;
    }
    this.isOpen = false;
    this.root.hidden = true;
    this.tooltip.hidden = true;
    this.cursor.hidden = true;
    document.body.classList.remove("inventory-open");
    void this.store.flush().catch(() => {});
    return true;
  }
  update(dt: number): void {
    if (!this.isOpen) return;
    this.elapsed += dt;
    if (this.elapsed < 0.1) return;
    this.elapsed = 0;
    if (
      this.revision !== this.store.revision ||
      this.craftRevision !== this.store.crafting.revision
    )
      this.render();
    this.updateProgress();
  }
  message(text: string): void {
    this.text("inventory-notice", text);
  }
  private perform(
    result: OperationResult,
    success = "Supplies updated.",
  ): void {
    this.message(
      result.ok ? success : (result.error ?? "That move is unavailable."),
    );
    this.render();
  }
  private render(): void {
    this.revision = this.store.revision;
    this.craftRevision = this.store.crafting.revision;
    for (const button of this.root.querySelectorAll<HTMLButtonElement>(
      "[data-slot]",
    )) {
      const slot = Number(button.dataset.slot),
        a = this.store.inventory.get(slot),
        d = a ? ITEMS[a.itemId] : null,
        locked = this.store.inventory.isLocked(slot);
      button.setAttribute(
        "aria-label",
        `${slot >= 37 ? ["Head", "Chest", "Legs"][slot - 37] : slot < 30 ? "Inventory" : "Hotbar"} slot ${slot < 30 ? slot + 1 : slot - 29}: ${d ? `${d.name}, ${a!.quantity}` : "Empty"}${locked ? ", reserved for crafting" : ""}`,
      );
      button.title = d?.name ?? "Empty slot";
      button.draggable = false;
      button.classList.toggle("occupied", Boolean(a));
      button.classList.toggle("reserved", locked);
      button.classList.toggle("selected", slot === this.selected);
      button.classList.toggle(
        "equipped",
        slot === 30 + this.store.selectedSlot,
      );
      button.querySelector(".inventory-slot-key")!.textContent =
        slot >= 37
          ? ["HEAD", "CHEST", "LEGS"][slot - 37]
          : slot >= 30
            ? String(slot - 29)
            : String(slot + 1).padStart(2, "0");
      button.querySelector(".inventory-item-icon")!.innerHTML = d
        ? itemIcon(d.icon)
        : "<span>+</span>";
      button.querySelector(".inventory-item-quantity")!.textContent =
        a && d!.maxStack > 1 ? String(a.quantity) : "";
      const bar = button.querySelector<HTMLElement>(
        ".inventory-item-durability",
      )!;
      bar.hidden = !d?.durability;
      bar.style.setProperty(
        "--durability",
        `${a?.durability && d?.durability ? (a.durability / itemMaximum(a!)) * 100 : 0}%`,
      );
      bar.classList.toggle(
        "low",
        (a?.durability ?? 100) < (d?.durability ?? 0) * 0.25,
      );
    }
    const armorNames = ["Head", "Chest", "Legs"];
    this.text(
      "armor-defense",
      [37, 38, 39]
        .map((slot, i) => {
          const a = this.store.inventory.get(slot),
            armor = a ? effectiveItem(a).armor : undefined;
          return `${armorNames[i]} ${armor ? Math.round(armor.mitigation.slashing * 100) : 0}%`;
        })
        .join(" · ") + " slashing",
    );
    const slots = this.store.inventory.slots;
    this.text(
      "pack-capacity",
      `${slots.slice(0, 30).filter(Boolean).length} / 30 used`,
    );
    const held = this.store.inventory.get(CURSOR_SLOT),
      a = held ?? this.store.inventory.get(this.selected),
      d = a ? effectiveItem(a) : null;
    this.element("selected-item-details").innerHTML = d
      ? `<span class="detail-icon">${itemIcon(d.icon)}</span><div><span class="inventory-eyebrow">${held ? "IN HAND" : d.category.toUpperCase()}</span><h3>${d.name}${a && itemLevel(a) > 1 ? " · Level " + itemLevel(a) : ""}</h3><p>${d.description}</p><span class="item-facts">${a?.metadata?.charges ? `${a.metadata.charges} drinks · ` : ""}${a!.quantity} item${a!.quantity === 1 ? "" : "s"} · ${d.weight} kg each${d.durability ? ` · Durability ${a!.durability} / ${d.durability}` : ` · Stack ${d.maxStack}`}</span></div>`
      : '<span class="detail-icon empty-detail">+</span><div><span class="inventory-eyebrow">TRAVEL LIGHT. BUILD YOUR KIT.</span><h3>Room for discovery</h3><p>Gather trees, boulders and fiber bushes. Empty hotbar slots equip your hands.</p></div>';
    const recovery = Object.entries(this.store.inventory.recovery);
    this.element("recover-supplies").hidden = !recovery.length;
    this.text(
      "recover-supplies",
      `Recover saved supplies (${recovery.map(([id, q]) => `${q} ${ITEMS[id].name}`).join(", ")})`,
    );
    this.cursor.hidden = !held;
    if (held)
      this.cursor.innerHTML = `${itemIcon(ITEMS[held.itemId].icon)}<b>${held.quantity}</b><span>${ITEMS[held.itemId].name}</span>`;
    const useButton = this.element("use-item") as HTMLButtonElement;
    useButton.disabled =
      !d || d.category !== "consumable" || this.store.survival.dead;
    this.renderCrafting();
    this.tooltip.hidden = true;
  }
  private resetCraftQuantity(): void {
    this.quantity = 1;
    this.input("craft-quantity").value = "1";
  }
  private renderCrafting(): void {
    const recipes = recipeRegistry
      .all()
      .filter(
        (r) =>
          (this.category === "all" || r.category === this.category) &&
          r.name.toLowerCase().includes(this.search),
      );
    this.element("recipe-list").innerHTML = recipes.length
      ? recipes
          .map(
            (r) =>
              `<button data-recipe="${r.id}" class="recipe-card ${r.id === this.recipe ? "selected" : ""}"><span>${itemIcon(ITEMS[r.output.itemId].icon)}</span><span><strong>${r.name}</strong><small>${r.craftTime}s · ${r.category}</small></span><span class="recipe-arrow">↗</span></button>`,
          )
          .join("")
      : '<p class="empty-recipes">No matching recipes.</p>';
    for (const b of this.root.querySelectorAll("[data-category]"))
      b.setAttribute(
        "aria-selected",
        String((b as HTMLElement).dataset.category === this.category),
      );
    const r = recipeRegistry.get(this.recipe)!,
      d = ITEMS[r.output.itemId],
      q =
        Number.isSafeInteger(this.quantity) && this.quantity > 0
          ? this.quantity
          : 0;
    this.element("recipe-information").innerHTML =
      `<div class="recipe-title"><span>${itemIcon(d.icon)}</span><div><span class="inventory-eyebrow">${r.craftTime * q} SECONDS / ${r.station === "none" ? "HAND CRAFTING" : (stationRegistry.get(r.station)?.name ?? r.station)}</span><h3>${r.name}</h3></div></div><p>${d.description}</p><div class="ingredient-heading"><span>Ingredients</span><span>Available / needed</span></div>${r.ingredients
        .map((i) => {
          const have = this.store.crafting.available(i.itemId),
            need = i.quantity * q;
          return `<div class="ingredient-row ${have < need ? "missing" : ""}"><span>${itemIcon(ITEMS[i.itemId].icon)}${ITEMS[i.itemId].name}</span><strong>${have} / ${need}</strong></div>`;
        })
        .join("")}`;
    const plan = this.store.crafting.preview(this.recipe, this.quantity);
    (this.element("craft-button") as HTMLButtonElement).disabled = !plan.ok;
    this.element("craft-button").innerHTML =
      `Craft ${q || 1} ${q === 1 ? "item" : "items"} <span>↗</span>`;
    this.text(
      "craft-reason",
      plan.ok
        ? "Ingredients and output space are reserved while crafting."
        : (plan.error ?? "Cannot craft."),
    );
    this.element("craft-reason").classList.toggle("unavailable", !plan.ok);
    const jobs = this.store.crafting.jobs;
    this.text("queue-count", `${jobs.length} / 8`);
    this.element("craft-queue").innerHTML = jobs.length
      ? jobs
          .map(
            (j) =>
              `<div class="queue-job" data-job="${j.id}"><span>${itemIcon(ITEMS[recipeRegistry.get(j.recipeId)!.output.itemId].icon)}</span><div><strong>${recipeRegistry.get(j.recipeId)!.name} × ${j.quantity}</strong><small class="queue-time"></small><div class="queue-track"><i></i></div></div><button data-cancel-job="${j.id}" aria-label="Cancel ${recipeRegistry.get(j.recipeId)!.name} craft">×</button></div>`,
          )
          .join("")
      : '<p class="empty-queue">Nothing in the queue.<br>Make something worth carrying.</p>';
    this.updateProgress();
  }
  private updateProgress(): void {
    const now = this.store.survival.clockMs;
    for (const j of this.store.crafting.jobs) {
      const node = this.root.querySelector<HTMLElement>(`[data-job="${j.id}"]`);
      if (!node) continue;
      const fraction = Math.max(
        0,
        Math.min(1, (now - j.startedAt) / (j.finishAt - j.startedAt)),
      );
      node.querySelector("i")!.style.transform = `scaleX(${fraction})`;
      node.querySelector(".queue-time")!.textContent =
        now < j.startedAt
          ? `Queued · ${Math.ceil((j.startedAt - now) / 1000)}s until start`
          : `${Math.max(0, Math.ceil((j.finishAt - now) / 1000))}s remaining`;
    }
  }
  private showTooltip(slot: HTMLElement): void {
    const i = Number(slot.dataset.slot),
      a = this.store.inventory.get(i);
    if (!a || this.store.inventory.get(CURSOR_SLOT)) {
      this.tooltip.hidden = true;
      return;
    }
    const d = effectiveItem(a);
    this.tooltip.replaceChildren();
    const title = document.createElement("strong"),
      body = document.createElement("span");
    title.textContent = d.name;
    body.textContent = `${d.description}${d.durability ? ` Durability ${a.durability}/${d.durability}.` : ""}${this.store.inventory.isLocked(i) ? " Reserved for crafting." : ""}`;
    this.tooltip.append(title, body);
    const rect = slot.getBoundingClientRect();
    this.tooltip.style.left = `${Math.max(12, Math.min(innerWidth - 292, rect.right + 12))}px`;
    this.tooltip.style.top = `${Math.max(12, Math.min(innerHeight - 155, rect.top))}px`;
    this.tooltip.hidden = false;
  }
  private dismissDrop(): void {
    this.pendingDrop = null;
    this.element("drop-confirmation").hidden = true;
  }
  private element(id: string): HTMLElement {
    return this.root.querySelector<HTMLElement>(`#${id}`)!;
  }
  private input(id: string): HTMLInputElement {
    return this.element(id) as HTMLInputElement;
  }
  private text(id: string, value: string): void {
    this.element(id).textContent = value;
  }
  dispose(): void {
    this.abort.abort();
    this.root.remove();
    this.tooltip.remove();
    this.cursor.remove();
  }
}
