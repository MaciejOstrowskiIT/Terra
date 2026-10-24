import { mountStorageCursor } from "./react/features/storage/StorageCursor";
import { createStorageView } from "./react/features/storage/StorageView";
import { mountStorageWorkspace } from "./react/features/storage/StorageWorkspace";
import { StationPanel } from "./StationPanel";
import { itemMaximum } from "../crafting/EquipmentStats";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import {
  CURSOR_SLOT,
  type OperationResult,
} from "../inventory/InventoryService";
import { ITEMS } from "../items/ItemRegistry";
import type { InventorySlot } from "../items/ItemInstance";

import { containWorkspaceFocus } from "./WorkspaceParts";
type Side = "player" | "container";
interface Address {
  side: Side;
  slot: number;
}
export class ContainerUI {
  readonly root = document.createElement("section");
  private stationPanel: StationPanel;
  private presentation: ReturnType<typeof mountStorageWorkspace>;
  isOpen = false;
  containerId = "";
  private abort = new AbortController();
  private revision = -1;
  private touchSelection = false;
  private touchAddress: Address | null = null;
  private origin: Address | null = null;
  private elapsed = 0;
  private suppressClick = 0;
  private ghost = document.createElement("div");
  private cursor = mountStorageCursor(this.ghost);
  private drag: {
    address: Address;
    uid: string;
    x: number;
    y: number;
    active: boolean;
  } | null = null;
  constructor(
    private store: WorldMutationStore,
    private onClose: () => void,
  ) {
    this.root.id = "container-screen";
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", "Wooden storage box");
    this.presentation = mountStorageWorkspace(
      this.root,
      createStorageView(store, ""),
      onClose,
    );
    this.stationPanel = new StationPanel(
      store,
      this.root.querySelector(".station-host")!,
      (text) => this.message(text),
    );
    this.ghost.className = "storage-cursor";
    this.ghost.hidden = true;
    document.body.append(this.root, this.ghost);
    const opts = { signal: this.abort.signal };
    const actions = this.root.querySelector(".mobile-storage-actions")!;
    actions.addEventListener(
      "click",
      (e) => {
        const target = e.target as HTMLElement,
          a = this.touchAddress;
        if (!a) return;
        const item = this.item(a);
        if (target.closest("[data-touch-transfer]"))
          this.perform(
            this.store.buildings.quickTransfer(
              this.containerId,
              a.side,
              a.slot,
              item?.uid,
            ),
          );
        if (
          item &&
          (target.closest("[data-touch-take]") ||
            target.closest("[data-touch-split]"))
        ) {
          if (this.store.inventory.get(CURSOR_SLOT)) {
            this.message("Place the held stack first.");
            return;
          }
          this.origin = a;
          this.perform(
            this.move(
              a,
              { side: "player", slot: CURSOR_SLOT },
              target.closest("[data-touch-split]")
                ? Math.ceil(item.quantity / 2)
                : undefined,
              item.uid,
            ),
          );
        }
      },
      opts,
    );
    document.addEventListener(
      "keydown",
      (e) => {
        if (this.isOpen) containWorkspaceFocus(this.root, e);
      },
      { ...opts, capture: true },
    );
    this.root.addEventListener(
      "click",
      (event) => {
        if (performance.now() < this.suppressClick) return;
        const a = this.address(event.target);
        if (!a) return;
        const item = this.item(a);
        this.details(item);
        this.touchAddress = a;
        if (this.touchSelection && !this.store.inventory.get(CURSOR_SLOT)) {
          this.message(
            item
              ? `${ITEMS[item.itemId].name} selected. Choose an action below.`
              : "Empty slot.",
          );
          return;
        }
        if ((event as MouseEvent).shiftKey) {
          if (this.store.inventory.get(CURSOR_SLOT)) {
            this.message("Place the held stack first.");
            return;
          }
          this.perform(
            this.store.buildings.quickTransfer(
              this.containerId,
              a.side,
              a.slot,
              item?.uid,
            ),
          );
          return;
        }
        if (this.store.inventory.get(CURSOR_SLOT))
          this.perform(this.move({ side: "player", slot: CURSOR_SLOT }, a));
        else if (item) {
          this.origin = a;
          this.perform(this.move(a, { side: "player", slot: CURSOR_SLOT }));
        }
        this.details(this.item(a) ?? this.store.inventory.get(CURSOR_SLOT));
      },
      opts,
    );
    this.root.addEventListener(
      "contextmenu",
      (event) => {
        const a = this.address(event.target);
        if (!a) return;
        event.preventDefault();
        const held = this.store.inventory.get(CURSOR_SLOT);
        if (held)
          this.perform(this.move({ side: "player", slot: CURSOR_SLOT }, a, 1));
        else {
          const item = this.item(a);
          if (item) {
            this.origin = a;
            this.perform(
              this.move(
                a,
                { side: "player", slot: CURSOR_SLOT },
                Math.ceil(item.quantity / 2),
              ),
            );
          }
        }
        this.details(this.item(a) ?? this.store.inventory.get(CURSOR_SLOT));
      },
      opts,
    );
    this.root.addEventListener(
      "pointerdown",
      (event) => {
        this.touchSelection = event.pointerType === "touch";
        if (this.touchSelection) return;
        const a = this.address(event.target);
        if (
          !a ||
          event.button !== 0 ||
          event.shiftKey ||
          this.store.inventory.get(CURSOR_SLOT)
        )
          return;
        const item = this.item(a);
        if (item)
          this.drag = {
            address: a,
            uid: item.uid,
            x: event.clientX,
            y: event.clientY,
            active: false,
          };
      },
      opts,
    );
    this.root.addEventListener(
      "pointermove",
      (event) => {
        this.ghost.style.transform = `translate(${event.clientX + 16}px,${event.clientY + 16}px)`;
        if (
          this.drag &&
          event.buttons & 1 &&
          Math.hypot(event.clientX - this.drag.x, event.clientY - this.drag.y) >
            7
        ) {
          this.drag.active = true;
          this.suppressClick = performance.now() + 150;
          const item = this.item(this.drag.address);
          if (item) {
            this.cursor.show(ITEMS[item.itemId].icon, item.quantity);
            this.ghost.hidden = false;
          }
        }
      },
      opts,
    );
    document.addEventListener(
      "pointerup",
      (event) => {
        if (!this.isOpen) return;
        if (this.drag?.active) {
          const to = this.address(event.target);
          if (to)
            this.perform(
              this.move(this.drag.address, to, undefined, this.drag.uid),
            );
          this.suppressClick = performance.now() + 150;
        }
        this.drag = null;
        this.renderCursor();
      },
      opts,
    );
    document.addEventListener(
      "pointercancel",
      () => {
        this.drag = null;
        if (this.isOpen) this.renderCursor();
      },
      opts,
    );
    document.addEventListener(
      "keydown",
      (event) => {
        if (
          this.isOpen &&
          /^(Digit|Numpad)[1-6]$/.test(event.code) &&
          !(event.target instanceof HTMLInputElement) &&
          !(event.target instanceof HTMLSelectElement)
        ) {
          event.preventDefault();
          this.store.selectSlot(Number(event.code.slice(-1)) - 1);
          this.render();
        }
      },
      opts,
    );
  }
  private address(target: EventTarget | null): Address | null {
    const element = (target as HTMLElement | null)?.closest<HTMLElement>(
      "#container-screen [data-storage-slot]",
    );
    return element
      ? {
          side: element.dataset.storageSide as Side,
          slot: Number(element.dataset.storageSlot),
        }
      : null;
  }
  private item(a: Address): InventorySlot {
    return a.side === "player"
      ? this.store.inventory.get(a.slot)
      : (this.store.buildings.get(this.containerId)?.container?.slots[a.slot] ??
          null);
  }
  private move(
    a: Address,
    b: Address,
    quantity?: number,
    uid?: string,
  ): OperationResult {
    if (a.side === "player" && b.side === "player")
      return this.store.inventory.move(a.slot, b.slot, quantity, uid);
    return this.store.buildings.transfer(
      this.containerId,
      a.side,
      a.slot,
      b.side,
      b.slot,
      quantity,
      uid,
    );
  }
  show(id: string): boolean {
    if (!this.store.buildings.get(id)?.container) return false;
    this.root.setAttribute(
      "aria-label",
      this.store.stations.definition(id)?.name ?? "Wooden storage box",
    );
    this.containerId = id;
    this.touchAddress = null;
    this.isOpen = true;
    this.root.hidden = false;
    document.body.classList.add("container-open");
    this.origin = null;
    this.render();
    (this.root.querySelector(".inventory-close") as HTMLButtonElement).focus({
      preventScroll: true,
    });
    return true;
  }
  hide(force = false): boolean {
    let result = this.store.inventory.returnCursor(
      this.origin?.side === "player" ? this.origin.slot : undefined,
    );
    if (!result.ok && this.store.buildings.get(this.containerId)?.container) {
      result = this.store.buildings.quickTransfer(
        this.containerId,
        "player",
        CURSOR_SLOT,
      );
    }
    if (this.store.inventory.get(CURSOR_SLOT) && !force) {
      this.message(
        "Place the held stack before closing; no items were removed.",
      );
      return false;
    }
    this.store.buildings.removeEmptyLootBag(this.containerId);
    this.isOpen = false;
    this.root.hidden = true;
    this.ghost.hidden = true;
    document.body.classList.remove("container-open");
    void this.store.flush().catch(() => {});
    return true;
  }
  update(dt: number): void {
    if (!this.isOpen) return;
    if (!this.store.buildings.get(this.containerId)?.container) {
      this.onClose();
      return;
    }
    this.elapsed += dt;
    if (this.elapsed < 0.1) return;
    this.elapsed = 0;
    if (this.revision !== this.store.revision) this.render();
    this.stationPanel.render(this.containerId);
    this.text("storage-save-state", this.store.status);
  }
  private render(): void {
    this.revision = this.store.revision;
    const box = this.store.buildings.get(this.containerId)?.container;
    if (!box) return;
    this.stationPanel.render(this.containerId);
    const isStation = !!this.store.stations.definition(this.containerId);
    this.root.classList.toggle("station-screen", isStation);
    this.presentation.publish(createStorageView(this.store, this.containerId));
    this.renderCursor();
    this.root.dataset.state = JSON.stringify({
      id: this.containerId,
      player: this.store.inventory.slots,
      container: box.slots.slice(
        0,
        this.store.buildings.containerSize(this.containerId),
      ),
    });
  }
  private renderCursor(): void {
    const a = this.store.inventory.get(CURSOR_SLOT);
    this.ghost.hidden = !a;
    if (a) this.cursor.show(ITEMS[a.itemId].icon, a.quantity);
  }
  private details(a: InventorySlot): void {
    this.text("storage-selected-name", a ? ITEMS[a.itemId].name : "Empty slot");
    this.text(
      "storage-selected-description",
      a
        ? `${ITEMS[a.itemId].description}${a.durability !== undefined ? ` Durability ${a.durability}/${itemMaximum(a)}.` : ""}`
        : "Choose a stack to move or split.",
    );
  }
  private perform(result: OperationResult): void {
    if (result.ok) {
      this.store.buildings.removeEmptyLootBag(this.containerId);
      if (!this.store.buildings.get(this.containerId)) {
        this.onClose();
        return;
      }
    }
    this.message(
      result.ok
        ? "Items transferred."
        : (result.error ?? "Cannot move this stack."),
    );
    this.render();
  }
  private message(text: string): void {
    this.text("storage-notice", text);
  }
  private text(id: string, text: string): void {
    this.presentation.text(id, text);
  }
  dispose(): void {
    this.stationPanel.dispose();
    this.presentation.dispose();
    this.abort.abort();
    this.root.remove();
    this.cursor.dispose();
    this.ghost.remove();
  }
}
