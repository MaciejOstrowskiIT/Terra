import { CraftingViewStore, createCraftingView } from "./react/features/inventory/CraftingViewStore";
import { mountCraftingWorkspace } from "./react/features/inventory/CraftingWorkspace";
import { workspaceTabs } from "./MobileWorkspace";
import { mountInventoryWorkspace } from "./react/features/inventory/mountInventoryWorkspace";
import { mountInventoryPresentation } from "./react/features/inventory/InventoryPresentation";
import { createInventoryView, InventoryViewStore } from "./react/features/inventory/InventoryViewStore";
import { flushSync } from "react-dom";
import {
  itemMaximum,
  effectiveItem,
} from "../crafting/EquipmentStats";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import {
  CURSOR_SLOT,
  type OperationResult,
} from "../inventory/InventoryService";
import { ITEMS } from "../items/ItemRegistry";
import { itemIcon } from "./ItemIcons";
import {
  EquipmentPanel,
  containWorkspaceFocus,
} from "./WorkspaceParts";
export class InventoryUI {
  readonly root = document.createElement("section");
  isOpen = false;
  onUse: (slot: number) => void = () => {};
  private abort = new AbortController();
  private unmountWorkspace: () => void;
  private unmountPresentation: () => void;
  private viewStore: InventoryViewStore;
  private craftingView: CraftingViewStore;
  private unmountCrafting: () => void;
  private selected = 0;
  private touchSelection = false;
  private packSearch = "";
  private packCategory = "all";
  private origin: number | undefined;
  private recipe = "stone-axe";
  private category = "all";
  private search = "";
  private quantity = 1;
  private equipment: EquipmentPanel;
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
      <div class="inventory-body"><section class="pack-column" aria-label="Backpack">
        <div class="inventory-section-heading"><h2>Inventory <span>30 SLOTS</span></h2><span id="pack-capacity"></span></div>
        <div id="inventory-grid" class="inventory-grid" role="group" aria-label="Main inventory slots"></div>
        <div class="inventory-section-heading hotbar-heading"><h2>Quick access <span>1 — 6</span></h2><span>Selected slot equips your tool</span></div>
        <div id="inventory-hotbar" class="inventory-grid" role="group" aria-label="Inventory hotbar"></div>
        <div class="inventory-section-heading"><h2>Armor <span>HEAD / CHEST / LEGS</span></h2><span id="armor-defense"></span></div><div id="inventory-armor" class="inventory-grid" role="group" aria-label="Armor equipment slots"></div>
        <div id="character-attributes" class="item-facts"></div><div id="selected-item-details" class="selected-item-details"></div>
        <div class="item-actions"></div>
        <button id="recover-supplies" hidden>Recover migrated supplies</button>
      </section><section class="craft-column" aria-label="Crafting"></section></div>
      <div id="drop-confirmation" class="drop-confirmation" role="alertdialog" aria-label="Confirm item drop" hidden><div><h2>Leave this item behind?</h2><p id="drop-description"></p><p>It will be removed permanently. World drops arrive in a later stage.</p><button id="cancel-drop">Keep item</button><button id="confirm-drop" class="danger-action">Remove item</button></div></div>
    </div>`;
    this.equipment = new EquipmentPanel(store);
    // Move the existing controls; their IDs, delegated handlers and inventory addresses stay intact.
    for (const id of [
      "inventory-armor",
      "armor-defense",
      "character-attributes",
    ])
      this.root.querySelector(`#${id}`)!.remove();
    this.root.querySelector(".inventory-body")!.prepend(this.equipment.root);
    // The former armor heading has no controls after moving equipment to its own column.
    for (const heading of this.root.querySelectorAll(
      ".pack-column .inventory-section-heading",
    ))
      if (heading.textContent?.includes("HEAD / CHEST / LEGS"))
        heading.remove();
    this.tooltip.id = "item-tooltip";
    this.tooltip.hidden = true;
    this.tooltip.setAttribute("role", "tooltip");
    this.cursor.id = "cursor-item";
    this.cursor.hidden = true;
    this.unmountWorkspace = mountInventoryWorkspace(
      this.root,
      this.root.querySelector<HTMLElement>(".inventory-body")!,
      this.root.querySelector<HTMLElement>("#drop-confirmation")!,
      () => this.onClose(),
    );
    this.viewStore = new InventoryViewStore(createInventoryView(store, {
      selected: this.selected, search: this.packSearch, category: this.packCategory,
    }));
    this.unmountPresentation = mountInventoryPresentation(this.root, this.viewStore, this.tooltip);
    this.craftingView = new CraftingViewStore(createCraftingView(store.crafting, store.attributes.crafting, {
      recipe: this.recipe, category: this.category, search: this.search, quantity: this.quantity,
    }));
    this.unmountCrafting = mountCraftingWorkspace(this.root.querySelector<HTMLElement>(".craft-column")!, this.craftingView);
    document.body.append(this.root, this.tooltip, this.cursor);
    const opts = { signal: this.abort.signal };
    workspaceTabs(
      this.root,
      this.root.querySelector(".inventory-body")!,
      [
        ["pack", "Inventory"],
        ["craft", "Crafting"],
        ["equipment", "Equipment"],
      ],
      this.abort.signal,
    );
    const sheet = document.createElement("details");
    sheet.className = "mobile-item-sheet";
    const compact = matchMedia("(max-width: 600px)");
    sheet.open = !compact.matches;
    compact.addEventListener(
      "change",
      () => {
        sheet.open = !compact.matches;
        this.root
          .querySelector(compact.matches ? ".inventory-body" : ".pack-column")!
          .append(sheet);
      },
      opts,
    );
    sheet.innerHTML =
      "<summary>Selected item · actions <span>⌃</span></summary>";
    sheet.append(
      this.root.querySelector("#selected-item-details")!,
      this.root.querySelector(".item-actions")!,
    );
    this.root
      .querySelector(compact.matches ? ".inventory-body" : ".pack-column")!
      .append(sheet);
    const search = document.createElement("input");
    search.type = "search";
    search.className = "pack-search";
    search.placeholder = "Search inventory…";
    search.setAttribute("aria-label", "Search inventory");
    search.addEventListener(
      "input",
      () => {
        this.packSearch = search.value.toLowerCase();
        this.render();
      },
      opts,
    );
    this.root.querySelector("#inventory-grid")!.before(search);
    const filter = document.createElement("select");
    filter.className = "pack-filter";
    filter.setAttribute("aria-label", "Filter inventory");
    filter.innerHTML = [
      ["all", "All items"],
      ["tool", "Tools & weapons"],
      ["resource", "Materials"],
      ["consumable", "Food & supplies"],
      ["placeable", "Placeables"],
      ["armor", "Armor"],
    ]
      .map(([id, label]) => `<option value="${id}">${label}</option>`)
      .join("");
    filter.addEventListener(
      "change",
      () => {
        this.packCategory = filter.value;
        this.render();
      },
      opts,
    );
    search.before(filter);
    this.root.addEventListener(
      "click",
      (event) => {
        const target = event.target as HTMLElement,
          slot = target.closest<HTMLElement>("[data-slot]");
        const step = target.closest<HTMLElement>("[data-quantity-step]");
        if (step) {
          this.quantity = Math.max(
            1,
            Math.min(10, this.quantity + Number(step.dataset.quantityStep)),
          );
          this.input("craft-quantity").value = String(this.quantity);
          this.renderCrafting();
          return;
        }
        if (slot && performance.now() > this.draggedUntil) {
          const i = Number(slot.dataset.slot);
          this.selected = i;
          const held = this.store.inventory.get(CURSOR_SLOT);
          if (this.touchSelection && !held) {
            this.render();
            sheet.open = true;
            return;
          }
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
        this.touchSelection = event.pointerType === "touch";
        if (this.touchSelection) return;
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
        const from = (event.target as HTMLElement).closest("[data-slot]");
        if (from && !from.contains(event.relatedTarget as Node | null))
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
        containWorkspaceFocus(this.root, e);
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
    this.equipment.update();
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
    this.equipment.update();
    const attributes = this.store.attributes;
    this.text(
      "character-attributes",
      `Character Lv ${this.store.progression.level} · HP ${Math.round(attributes.health)} · Stamina ${Math.round(attributes.stamina)} · Oxygen ${Math.round(attributes.oxygen)} · Damage ×${attributes.damage.toFixed(2)} · Move ×${attributes.movement.toFixed(2)} · Harvest ×${attributes.harvesting.toFixed(2)} · Craft ×${attributes.crafting.toFixed(2)} · K: skills & perks`,
    );
    this.revision = this.store.revision;
    this.craftRevision = this.store.crafting.revision;
    flushSync(() => this.viewStore.publish(createInventoryView(this.store, {
      selected: this.selected, search: this.packSearch, category: this.packCategory,
    })));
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
    const held = this.store.inventory.get(CURSOR_SLOT);
    const recovery = Object.entries(this.store.inventory.recovery);
    this.element("recover-supplies").hidden = !recovery.length;
    this.text(
      "recover-supplies",
      `Recover saved supplies (${recovery.map(([id, q]) => `${q} ${ITEMS[id].name}`).join(", ")})`,
    );
    this.cursor.hidden = !held;
    if (held)
      this.cursor.innerHTML = `${itemIcon(ITEMS[held.itemId].icon)}<b>${held.quantity}</b><span>${ITEMS[held.itemId].name}</span>`;
    this.renderCrafting();
    this.tooltip.hidden = true;
  }
  private resetCraftQuantity(): void {
    this.quantity = 1;
    this.input("craft-quantity").value = "1";
  }
  private renderCrafting(): void {
    const view = createCraftingView(this.store.crafting, this.store.attributes.crafting, {
      recipe: this.recipe, category: this.category, search: this.search, quantity: this.quantity,
    });
    this.recipe = view.recipe;
    this.quantity = view.quantity;
    this.input("craft-quantity").value = Number.isFinite(this.quantity) ? String(this.quantity) : "";
    flushSync(() => this.craftingView.publish(view));
    this.updateProgress();
  }
  private updateProgress(): void {
    this.craftingView.tick(this.store.crafting.jobs, this.store.survival.clockMs);
  }
  private showTooltip(slot: HTMLElement): void {
    const i = Number(slot.dataset.slot);
    const a = this.store.inventory.get(i);
    if (!a || this.store.inventory.get(CURSOR_SLOT) || this.dragSource) {
      this.tooltip.hidden = true;
      return;
    }
    const d = effectiveItem(a);
    const facts = [
      `Amount: ${a.quantity}`,
      d.durability
        ? `Durability: ${a.durability ?? 0}/${itemMaximum(a)}`
        : `Stack max: ${d.maxStack}`,
      this.store.inventory.isLocked(i) ? "Reserved for crafting" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    flushSync(() => this.viewStore.setTooltip({ icon: d.icon, name: d.name,
      category: d.category.toUpperCase(), description: d.description, facts }));
    const rect = slot.getBoundingClientRect();
    const width = Math.min(318, innerWidth - 20);
    const preferRight = rect.right + width + 16 < innerWidth;
    this.tooltip.style.left = `${Math.max(10, Math.min(innerWidth - width - 10, preferRight ? rect.right + 12 : rect.left - width - 12))}px`;
    this.tooltip.style.top = `${Math.max(10, Math.min(innerHeight - 190, rect.top))}px`;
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
    this.unmountCrafting();
    this.unmountPresentation();
    this.unmountWorkspace();
    this.root.remove();
    this.tooltip.remove();
    this.cursor.remove();
  }
}
