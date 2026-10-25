import { mountTestToolsWorkspace } from "../ui/react/features/settings/TestToolsWorkspace";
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
  private presentation: ReturnType<typeof mountTestToolsWorkspace>;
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
    this.presentation = mountTestToolsWorkspace(this.root);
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
    const query = this.root
      .querySelector<HTMLInputElement>("[data-search]")!
      .value.toLowerCase()
      .trim();
    this.presentation.patch({
      options: itemRegistry
        .all()
        .filter(
          (d) =>
            d.id !== "hands" &&
            (d.name + " " + d.id).toLowerCase().includes(query),
        )
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((d) => ({ id: d.id, name: d.name })),
    });
  }
  private status(text: string): void {
    this.presentation.patch({ status: text });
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
    this.presentation.patch({
      access: !available
        ? "Server test tools are disabled. The operator must set TEST_TOOLS_ENABLED=true."
        : authorized
          ? "Test tools active for your character."
          : "Multiplayer: administrator access is required.",
      authHidden: !available || authorized || !this.actions.authenticate,
      disabled: this.busy || !authorized,
      busy: this.busy,
      free: this.store.buildings.freeBuild,
    });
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
    this.presentation.dispose();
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
