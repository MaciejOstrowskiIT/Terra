import { oreDefinitions } from "../underground/UndergroundResourceGenerator";
import { ITEMS } from "../items/ItemDefinitions";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { MaterialKind } from "../resources/ResourceIdentity";
import { RESOURCE_DEFINITIONS } from "../resources/HarvestingRules";
import type { GatheringSystem } from "../resources/GatheringSystem";

import { uiBindings } from "../ui/react/bridge/UIBindings";
import { mountGatheringView } from "../ui/react/features/hud/GatheringView";

export class GatheringHUD {
  private presentation: ReturnType<typeof mountGatheringView>;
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
    this.presentation = mountGatheringView(onSelect);
  }
  swing(): void {
    this.swingUntil = performance.now() + 240;
    uiBindings.class("gathering-hud", "swinging", true);
  }
  reward(amount: number, material: MaterialKind): void {
    this.presentation.reward(`+${amount} ${ITEMS[material].name}`);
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
      uiBindings.text("wood-count", String(this.store.resources.wood));
      uiBindings.text("stone-count", String(this.store.resources.stone));
      uiBindings.text("fiber-count", String(this.store.resources.fiber));
      this.presentation.slots(
        Array.from({ length: 6 }, (_, i) => {
          const instance = this.store.inventory.get(30 + i),
            item = instance ? ITEMS[instance.itemId] : undefined;
          return {
            id: item?.id ?? "",
            name: item?.name ?? "Empty",
            icon: item?.icon ?? "",
            quantity:
              item && item.maxStack > 1 ? String(instance!.quantity) : "",
            selected: i === this.store.selectedSlot,
            durability: item?.durability
              ? (100 * (instance?.durability ?? 0)) / item.durability
              : null,
          };
        }),
      );
      uiBindings.text(
        "selected-tool",
        system.selectedItem?.name ?? "Empty slot",
      );
      uiBindings.text(
        "selected-tool-help",
        system.selectedItem.equipment?.model === "rod"
          ? "Hold LMB · cast / reel"
          : system.selectedItem.id === "torch"
            ? "B · place torch"
            : system.selectedItem.category === "placeable"
              ? "B · build"
              : "LMB · harvest",
      );
    }
    this.elapsed += dt;
    if (this.elapsed < 0.05) return;
    this.elapsed = 0;
    uiBindings.text("save-status", this.networkStatus?.() ?? this.store.status);
    uiBindings.class(
      "save-status",
      "save-error",
      Boolean(this.store.lastError),
    );
    if (performance.now() > this.swingUntil)
      uiBindings.class("gathering-hud", "swinging", false);
    const target = enabled ? system.targeting.target : null;
    uiBindings.hidden("harvest-target", !target);
    uiBindings.class("crosshair", "harvest-targeted", Boolean(target));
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
        uiBindings.text("harvest-name", definition.name);
        uiBindings.text("harvest-health", `${Math.ceil(health)} / ${max}`);
        uiBindings.style("harvest-bar", "transform", `scaleX(${health / max})`);
        uiBindings.text(
          "harvest-action",
          system.selectedItem?.category === "tool" && system.selectedItem.damage
            ? ore
              ? `LMB · mine · tier ${ore.tier} required`
              : "LMB · hold to harvest"
            : "Equip a tool or select an empty slot",
        );
      }
    } else this.lastTarget = "";
    uiBindings.text(
      "gather-debug",
      `Seed ${this.store.seed}\nTouched ${this.store.mutations.size} · removed ${this.removedIds.length}\n${this.store.status}${this.store.lastError ? ` · ${this.store.lastError}` : ""}`,
    );
    uiBindings.attribute(
      "gather-debug",
      "data-state",
      JSON.stringify({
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
      }),
    );
  }
  clearFeedback(): void {
    this.presentation.clear();
  }
  dispose(): void {
    this.abort.abort();
    this.presentation.dispose();
  }
}
