import { oreDefinitions } from "../underground/UndergroundResourceGenerator";
import { ITEMS } from "../items/ItemDefinitions";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { MaterialKind } from "../resources/ResourceIdentity";
import { RESOURCE_DEFINITIONS } from "../resources/HarvestingRules";
import type { GatheringSystem } from "../resources/GatheringSystem";

import { itemIcon as icon } from "../ui/ItemIcons";

export class GatheringHUD {
  private buttons: HTMLButtonElement[] = [];
  private floaters: HTMLElement[] = [];
  private floatIndex = 0;
  private revision = -1;
  private elapsed = 0;
  private lastTarget = "";
  private abort = new AbortController();
  private swingUntil = 0;
  private removedIds: string[] = [];
  constructor(
    private store: WorldMutationStore,
    onSelect: (index: number) => void,
    private networkStatus?: () => string,
  ) {
    const hotbar = document.getElementById("hotbar")!;
    for (let i = 0; i < 6; i++) {
      const button = document.createElement("button");
      button.className = "hotbar-slot";
      button.type = "button";
      button.innerHTML = `<span class="slot-key">${i + 1}</span><span class="item-icon"></span><span class="slot-quantity"></span><span class="hotbar-durability"></span>`;
      button.addEventListener("click", () => onSelect(i), {
        signal: this.abort.signal,
      });
      hotbar.append(button);
      this.buttons.push(button);
    }
    for (let i = 0; i < 8; i++) {
      const node = document.createElement("span");
      node.className = "resource-float";
      document.getElementById("resource-floats")!.append(node);
      this.floaters.push(node);
    }
  }
  swing(): void {
    this.swingUntil = performance.now() + 240;
    document.getElementById("gathering-hud")!.classList.add("swinging");
  }
  reward(amount: number, material: MaterialKind): void {
    const node = this.floaters[this.floatIndex++ % this.floaters.length];
    node.classList.remove("floating");
    void node.offsetWidth;
    node.textContent = `+${amount} ${ITEMS[material].name}`;
    node.style.marginLeft = `${((this.floatIndex % 3) - 1) * 36}px`;
    node.classList.add("floating");
  }
  update(
    dt: number,
    system: Pick<GatheringSystem, "selectedItem" | "targeting">,
    enabled: boolean,
  ): void {
    // Resource rewards and slot changes are reflected in this same render frame.
    if (this.revision !== this.store.revision) {
      this.revision = this.store.revision;
      this.removedIds = [...this.store.mutations.values()]
        .filter((entry) => entry.removed)
        .map((entry) => entry.id);
      document.getElementById("wood-count")!.textContent = String(
        this.store.resources.wood,
      );
      document.getElementById("stone-count")!.textContent = String(
        this.store.resources.stone,
      );
      document.getElementById("fiber-count")!.textContent = String(
        this.store.resources.fiber,
      );
      this.buttons.forEach((button, i) => {
        const instance = this.store.inventory.get(30 + i),
          id = instance?.itemId,
          item = id ? ITEMS[id] : undefined,
          selected = i === this.store.selectedSlot;
        if (button.dataset.item !== (id ?? "")) {
          button.querySelector(".item-icon")!.innerHTML = item
            ? icon(item.icon)
            : '<span class="empty-slot">·</span>';
          button.dataset.item = id ?? "";
        }
        button.querySelector(".slot-quantity")!.textContent =
          item && item.maxStack > 1 ? String(instance!.quantity) : "";
        const durability =
          button.querySelector<HTMLElement>(".hotbar-durability")!;
        durability.hidden = !item?.durability;
        durability.style.width =
          (item?.durability
            ? (100 * (instance?.durability ?? 0)) / item.durability
            : 0) + "%";
        button.classList.toggle("selected", selected);
        button.setAttribute("aria-pressed", String(selected));
        button.setAttribute(
          "aria-label",
          `Slot ${i + 1}: ${item?.name ?? "Empty"}`,
        );
        button.title = `${i + 1} · ${item?.name ?? "Empty"}`;
      });
      document.getElementById("selected-tool")!.textContent =
        system.selectedItem?.name ?? "Empty slot";
      const hint = document.getElementById("selected-tool-help");
      if (hint)
        hint.textContent =
          system.selectedItem.equipment?.model === "rod"
            ? "Hold LMB · cast / reel"
            : system.selectedItem.id === "torch"
              ? "B · place torch"
              : system.selectedItem.category === "placeable"
                ? "B · build"
                : "LMB · harvest";
    }
    this.elapsed += dt;
    if (this.elapsed < 0.05) return;
    this.elapsed = 0;
    document.getElementById("save-status")!.textContent =
      this.networkStatus?.() ?? this.store.status;
    document
      .getElementById("save-status")!
      .classList.toggle("save-error", Boolean(this.store.lastError));
    if (performance.now() > this.swingUntil)
      document.getElementById("gathering-hud")!.classList.remove("swinging");
    const target = enabled ? system.targeting.target : null,
      panel = document.getElementById("harvest-target")!;
    panel.hidden = !target;
    document
      .querySelector(".crosshair")!
      .classList.toggle("harvest-targeted", Boolean(target));
    if (target) {
      const mutation = this.store.get(target.resource.id),
        ore = target.resource.ore && oreDefinitions[target.resource.ore],
        definition = ore
          ? { name: ore.name, maxHealth: ore.health }
          : RESOURCE_DEFINITIONS[target.resource.kind];
      const health = mutation?.health ?? definition.maxHealth,
        max = mutation?.maxHealth ?? definition.maxHealth;
      const label = `${target.resource.id}:${health}:${this.store.selectedSlot}`;
      if (label !== this.lastTarget) {
        this.lastTarget = label;
        document.getElementById("harvest-name")!.textContent = definition.name;
        document.getElementById("harvest-health")!.textContent =
          `${Math.ceil(health)} / ${max}`;
        document.getElementById("harvest-bar")!.style.transform =
          `scaleX(${health / max})`;
        document.getElementById("harvest-action")!.textContent =
          system.selectedItem?.category === "tool" && system.selectedItem.damage
            ? ore
              ? `LMB · mine · tier ${ore.tier} required`
              : "LMB · hold to harvest"
            : "Equip a tool or select an empty slot";
      }
    } else this.lastTarget = "";
    document.getElementById("gather-debug")!.textContent =
      `Seed ${this.store.seed}\nTouched ${this.store.mutations.size} · removed ${this.removedIds.length}\n${this.store.status}${this.store.lastError ? ` · ${this.store.lastError}` : ""}`;
    document.getElementById("gather-debug")!.dataset.state = JSON.stringify({
      seed: this.store.seed,
      resources: this.store.resources,
      selectedSlot: this.store.selectedSlot,
      touched: this.store.mutations.size,
      removedCount: this.removedIds.length,
      recentRemoved: this.removedIds.slice(-8),
      target: target
        ? {
            id: target.resource.id,
            kind: target.resource.kind,
            health:
              this.store.get(target.resource.id)?.health ??
              RESOURCE_DEFINITIONS[target.resource.kind].maxHealth,
            distance: target.distance,
          }
        : null,
      save: this.store.status,
    });
  }
  clearFeedback(): void {
    this.floaters.forEach((node) => node.classList.remove("floating"));
  }
  dispose(): void {
    this.abort.abort();
    this.buttons.forEach((button) => button.remove());
    this.floaters.forEach((node) => node.remove());
  }
}
