import "./test-tools.css";
import { itemRegistry } from "../items/ItemRegistry";
import type { OperationResult } from "../inventory/InventoryService";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
export interface TestToolsActions {
  available(): boolean;
  authorized(): boolean;
  authenticate?(key: string): Promise<OperationResult>;
  grant(
    item: string,
    quantity: number,
  ): OperationResult | Promise<OperationResult>;
  setFreeBuild(enabled: boolean): OperationResult | Promise<OperationResult>;
}
/** Shared settings UI. Multiplayer supplies intent dispatch, never local inventory writes. */
export class TestToolsSettings {
  readonly root = document.createElement("section");
  isOpen = false;
  private abort = new AbortController();
  private busy = false;
  constructor(
    private store: WorldMutationStore,
    private actions: TestToolsActions,
    private open: () => boolean,
    private close: () => void,
  ) {
    this.root.className = "test-tools-settings";
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", "Settings and test tools");
    this.root.innerHTML = `<div class="test-tools-card"><header><div><small>TERRA / SETTINGS</small><h2>Testing & sandbox</h2></div><button data-close>Close · Esc</button></header><p data-access></p><form data-auth hidden><label>Administrator key<input type="password" name="admin-key" autocomplete="off" maxlength="128" spellcheck="false"></label><button type="submit">Unlock for this session</button><p>The key stays out of saves and browser storage. Access expires on disconnect.</p></form><fieldset data-controls><legend>Items</legend><label>Find an item<input type="search" data-search placeholder="wood, stone, tool…"></label><label>Item<select data-item aria-label="Item"></select></label><label>Quantity<input data-quantity aria-label="Quantity" type="number" min="1" max="10000" value="100"></label><button data-give>Give items</button><button data-wood>+100 Wood</button><hr><label class="free-building"><input type="checkbox" data-free> Build without material costs</label><p>Placement, collisions and support rules still apply. Free structures give no building XP or demolition refunds. This switch resets on world load / reconnect.</p></fieldset><p data-status role="status" aria-live="polite"></p></div>`;
    document.body.append(this.root);
    const signal = this.abort.signal;
    this.root
      .querySelector("[data-close]")!
      .addEventListener("click", () => this.hide(), { signal });
    this.root
      .querySelector("[data-search]")!
      .addEventListener("input", () => this.items(), { signal });
    this.root.querySelector("[data-auth]")!.addEventListener(
      "submit",
      (event) => {
        event.preventDefault();
        const key =
          this.root.querySelector<HTMLInputElement>("[name=admin-key]")!;
        const value = key.value;
        key.value = "";
        void this.run(
          () =>
            this.actions.authenticate?.(value) ?? {
              ok: false,
              error: "Authentication unavailable",
            },
          "Test tools unlocked for this connection.",
        );
      },
      { signal },
    );
    this.root.querySelector("[data-give]")!.addEventListener(
      "click",
      () => {
        const item =
            this.root.querySelector<HTMLSelectElement>("[data-item]")!.value,
          quantity = Number(
            this.root.querySelector<HTMLInputElement>("[data-quantity]")!.value,
          );
        if (
          !Number.isSafeInteger(quantity) ||
          quantity < 1 ||
          quantity > 10000
        ) {
          this.status("Choose a whole quantity from 1 to 10000.");
          return;
        }
        void this.run(
          () => this.actions.grant(item, quantity),
          `Added ${quantity} × ${itemRegistry.get(item)?.name ?? item} to your inventory.`,
        );
      },
      { signal },
    );
    this.root.querySelector("[data-wood]")!.addEventListener(
      "click",
      () => {
        void this.run(
          () => this.actions.grant("wood", 100),
          "Added 100 Wood to your inventory.",
        );
      },
      { signal },
    );
    this.root.querySelector("[data-free]")!.addEventListener(
      "change",
      (event) => {
        const enabled = (event.target as HTMLInputElement).checked;
        void this.run(
          () => this.actions.setFreeBuild(enabled),
          `Building material costs ${enabled ? "disabled" : "enabled"}.`,
        );
      },
      { signal },
    );
    document.addEventListener(
      "keydown",
      (event) => {
        if (!this.isOpen) return;
        if (event.code === "Escape") {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (!event.repeat) this.hide();
        }
        if (event.code === "Tab") {
          event.preventDefault();
          event.stopImmediatePropagation();
          const fields = [
            ...this.root.querySelectorAll<HTMLElement>("button,input,select"),
          ].filter((e) => !e.closest("[hidden]") && !e.matches(":disabled"));
          const i = fields.indexOf(document.activeElement as HTMLElement);
          fields[
            (i + (event.shiftKey ? -1 : 1) + fields.length) % fields.length
          ]?.focus();
        }
      },
      { signal, capture: true },
    );
    this.items();
  }
  private items(): void {
    const select = this.root.querySelector<HTMLSelectElement>("[data-item]")!,
      previous = select.value || "wood",
      query = this.root
        .querySelector<HTMLInputElement>("[data-search]")!
        .value.toLowerCase()
        .trim();
    select.replaceChildren();
    for (const d of itemRegistry
      .all()
      .filter(
        (d) =>
          d.id !== "hands" && `${d.name} ${d.id}`.toLowerCase().includes(query),
      )
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const option = document.createElement("option");
      option.value = d.id;
      option.textContent = `${d.name} (${d.id})`;
      select.append(option);
    }
    if ([...select.options].some((o) => o.value === previous))
      select.value = previous;
  }
  private status(text: string): void {
    this.root.querySelector("[data-status]")!.textContent = text;
  }
  private async run(
    operation: () => OperationResult | Promise<OperationResult>,
    success: string,
  ): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.sync();
    this.status("Waiting for confirmation…");
    try {
      const result = await operation();
      this.status(result.ok ? success : (result.error ?? "Operation rejected"));
    } catch {
      this.status(
        "Could not confirm the operation. Check your connection and inventory.",
      );
    } finally {
      this.busy = false;
      this.sync();
    }
  }
  private sync(): void {
    const available = this.actions.available(),
      authorized = available && this.actions.authorized();
    this.root.querySelector("[data-access]")!.textContent = !available
      ? "Server test tools are disabled. The operator must set TEST_TOOLS_ENABLED=true."
      : authorized
        ? "Test tools active for your character."
        : "Multiplayer: administrator access is required.";
    this.root.querySelector<HTMLElement>("[data-auth]")!.hidden =
      !available || authorized || !this.actions.authenticate;
    this.root.querySelector<HTMLFieldSetElement>("[data-controls]")!.disabled =
      this.busy || !authorized;
    this.root.querySelector<HTMLButtonElement>("[data-auth] button")!.disabled =
      this.busy;
    this.root.querySelector<HTMLInputElement>("[data-free]")!.checked =
      this.store.buildings.freeBuild;
  }
  show(): void {
    if (this.isOpen || !this.open()) return;
    this.isOpen = true;
    this.root.hidden = false;
    this.status("");
    this.sync();
    this.root.querySelector<HTMLButtonElement>("[data-close]")!.focus();
  }
  hide(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.hidden = true;
    this.root.querySelector<HTMLInputElement>("[name=admin-key]")!.value = "";
    this.close();
  }
  dispose(): void {
    this.abort.abort();
    this.root.remove();
  }
}
export function localTestTools(store: WorldMutationStore): TestToolsActions {
  return {
    available: () => true,
    authorized: () => true,
    grant: (id, quantity) =>
      store.survival.canAct()
        ? store.inventory.add(id, quantity)
        : {
            ok: false,
            error: "Respawn first, or wait until saving is available.",
          },
    setFreeBuild: (enabled) => {
      if (!store.ready || store.lastError)
        return { ok: false, error: "Wait for the world save" };
      store.buildings.freeBuild = enabled;
      return { ok: true };
    },
  };
}
