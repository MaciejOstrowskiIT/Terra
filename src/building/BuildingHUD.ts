import { uiBindings } from "../ui/react/bridge/UIBindings";
import { mountBuildingWorkspace } from "../ui/react/features/building/BuildingWorkspace";
import { buildingRegistry, type BuildingDefinition } from "./BuildingRegistry";
import type { BuildingService } from "./BuildingService";
import { ITEMS } from "../items/ItemRegistry";
import type { PlacementResult } from "./BuildingTypes";
const symbol = (id: string) => {
  const vertical: Record<string, string> = {
    ladder: "M10 3v30M26 3v30M10 8h16M10 14h16M10 20h16M10 26h16",
    hatch: "M4 24h28v7H4Zm3-2 4-17 20 4-5 16M16 18h7",
    "hatch-frame": "M3 7h30v25H3Zm8 6h14v12H11Z",
    "stair-opening": "M3 5h30v28H3ZM10 28v-7h6v-7h6V8h6",
  };
  if (vertical[id])
    return `<svg viewBox="0 0 36 36" aria-hidden="true"><path d="${vertical[id]}"/></svg>`;
  const path =
    id === "stairs"
      ? "M3 28h8v-8h8v-8h10"
      : id === "roof"
        ? "m3 24 15-16 15 16M7 22h22"
        : id === "door" || id === "doorway"
          ? "M7 31V4h22v27M12 30V9h12v21m-2-13h-1"
          : id === "pillar"
            ? "M13 4h10v28H13ZM10 8h16M10 28h16"
            : id === "triangle-foundation" || id === "triangle-floor"
              ? "m4 25 14-19 14 19-14 7Zm0 0h28M18 32v-7"
              : id === "wall"
                ? "M4 7h28v24H4ZM10 7v24m8-24v24m8-24v24M4 14h28M4 25h28"
                : id === "campfire"
                  ? "m6 29 24-7M6 22l24 7M18 4c8 10 15 14 5 17H13C3 18 15 10 18 4Z"
                  : id === "storage-box"
                    ? "m4 10 14-6 14 6v19l-14 4-14-4Zm0 0 14 6 14-6M18 16v17"
                    : "m3 12 15-7 15 7v14l-15 7-15-7Zm0 0 15 7 15-7M18 19v14";
  return `<svg viewBox="0 0 36 36" aria-hidden="true"><path d="${path}"/></svg>`;
};
const shortName = (id: string) =>
  id === "hatch-frame"
    ? "Hatch frame"
    : id === "stair-opening"
      ? "Stair opening"
      : id.includes(":")
        ? (buildingRegistry.get(id)?.name ?? id)
        : id === "triangle-foundation" || id === "triangle-floor"
          ? id === "triangle-floor"
            ? "Triangle floor"
            : "Triangle base"
          : id === "storage-box"
            ? "Storage"
            : id === "foundation"
              ? "Foundation"
              : id.charAt(0).toUpperCase() + id.slice(1);
const category = (d: BuildingDefinition) =>
  d.category ??
  (d.foundation || d.id === "floor" || d.id === "triangle-floor"
    ? "Floors"
    : d.id === "stairs"
      ? "Vertical Access"
      : ["door", "doorway"].includes(d.id)
        ? "Doors & Hatches"
        : "Structures");
export class BuildingHUD {
  readonly root = document.createElement("section");

  private wheel = document.createElement("section");
  menuOpen = false;
  private confirm = document.createElement("section");
  private presentation: ReturnType<typeof mountBuildingWorkspace>;
  private selected = -1;
  private abort = new AbortController();
  private category = "All";
  confirmationOpen = false;
  constructor(
    private service: BuildingService,
    onSelect: (i: number) => void,
    onDemo: () => void,
    onExit: () => void,
    onConfirm: () => void,
    onCancel: () => void,
    controls: {
      rotate: () => void;
      height: (direction: number) => void;
      menu: (open: boolean, escape?: boolean) => void;
    },
  ) {
    this.root.id = "building-hud";
    this.root.hidden = true;
    this.root.setAttribute("aria-label", "Base building");
    this.confirm.id = "building-confirmation";
    this.confirm.hidden = true;
    this.confirm.setAttribute("role", "alertdialog");
    this.confirm.setAttribute("aria-label", "Confirm demolition");

    this.wheel.id = "building-wheel";
    this.wheel.hidden = true;
    document.body.append(this.root, this.confirm, this.wheel);
    this.presentation = mountBuildingWorkspace(
      this.root,
      this.confirm,
      this.wheel,
      buildingRegistry.buildable().map((d) => ({
        id: d.id,
        name: d.name,
        description: d.description,
        label: shortName(d.id),
        category: category(d),
        art: symbol(d.model ?? d.id),
        cost: d.costs
          .map((c) => `${c.quantity} ${ITEMS[c.itemId]?.name ?? c.itemId}`)
          .join(" · "),
      })),
      {
        select: onSelect,
        menu: controls.menu,
        demo: onDemo,
        exit: onExit,
        confirm: onConfirm,
        cancel: onCancel,
        rotate: controls.rotate,
        height: controls.height,
        category: (name) => {
          this.category = name;
          this.filterPalette();
        },
      },
    );
  }
  setDebugData(key: "world" | "state", value: string): void {
    uiBindings.attribute("building-debug", "data-" + key, value);
  }
  setDebug(text: string): void {
    uiBindings.text("building-debug", text);
  }
  show(active: boolean): void {
    this.root.hidden = !active;
    document.body.classList.toggle("building-mode", active);
  }
  setMenu(open: boolean): void {
    this.menuOpen = open;
    document.body.classList.toggle("building-wheel-open", open);
    this.wheel.hidden = !open;
    this.root.classList.toggle("wheel-open", open);
    this.presentation.menu(open);
  }
  private filterPalette(): void {
    this.presentation.select(this.selected, this.category);
  }
  update(
    index: number,
    definition: BuildingDefinition,
    result: PlacementResult,
    demolishing: boolean,
    targetName = "",
    targetHealth = "",
    snapped = "",
    yaw = 0,
    lift = 0,
    descending = false,
  ): void {
    if (index !== this.selected) {
      if (this.category !== "All" && this.category !== category(definition)) {
        this.category = category(definition);
        this.filterPalette();
      }
      this.selected = index;
      this.presentation.select(index, this.category);
    }
    this.text(
      "build-piece-name",
      demolishing ? targetName || "Demolition" : definition.name,
    );
    this.text(
      "build-piece-detail",
      demolishing ? targetHealth : definition.description,
    );
    const height = definition.foundation && !demolishing;
    uiBindings.hidden("build-height", !height);
    uiBindings.hidden("build-piece-detail", false);
    uiBindings.hidden(
      "build-stair-direction",
      definition.id !== "stairs" || demolishing,
    );
    this.text(
      "build-stair-direction",
      descending
        ? "Descending from upper landing · R switches anchor"
        : "Ascending from lower landing · R switches anchor",
    );
    this.text(
      "build-height-value",
      snapped ? "Height matched" : `Lift +${lift.toFixed(1)} m`,
    );
    this.text(
      "build-height-hint",
      height ? "− / = · height 0–3 m · snapped bases match neighbours" : "",
    );
    uiBindings.disabled("build-lower", Boolean(snapped) || lift <= 0);
    uiBindings.disabled("build-raise", Boolean(snapped) || lift >= 3);
    uiBindings.disabled("build-rotate", demolishing);
    this.text(
      "build-rotation",
      `${((Math.round((yaw * 180) / Math.PI) % 360) + 360) % 360}°`,
    );
    this.text(
      "build-status",
      result.ok
        ? demolishing
          ? "LMB to review demolition"
          : snapped
            ? "Ready · snapped"
            : "Ready to place"
        : (result.error ?? "Aim at a supported surface."),
    );
    this.root.classList.toggle("placement-invalid", !result.ok);
    this.root.classList.toggle("demolition-mode", demolishing);
    this.text(
      "build-cost",
      demolishing
        ? "Refund 50% · dependent pieces may collapse"
        : this.service
            .costs(definition.id)
            .map(
              (c) =>
                `${c.quantity} ${ITEMS[c.itemId]?.name ?? c.itemId} · ${this.service.available(c.itemId)} available`,
            )
            .join(" · "),
    );
    this.text(
      "build-demolition",
      demolishing ? "Place pieces · V" : "Demolish · V",
    );
  }
  showConfirmation(id: string): void {
    const p = this.service.get(id),
      plan = this.service.demolitionPreview(id);
    this.confirm.hidden = false;
    this.confirmationOpen = true;
    document.body.classList.add("build-confirm-open");
    uiBindings.text(
      "build-confirm-description",
      p
        ? `${buildingRegistry.get(p.type)!.name} · ${p.health} / ${buildingRegistry.get(p.type)!.health} durability. ${Math.max(0, plan.affected.length - 1)} dependent piece(s) will collapse without refunds.`
        : "Structure unavailable.",
    );
    uiBindings.text(
      "build-confirm-refund",
      "Refund: " +
        (plan.refund
          .map((c) => `${c.quantity} ${ITEMS[c.itemId]?.name ?? c.itemId}`)
          .join(", ") || "none"),
    );
    uiBindings.text(
      "build-confirm-error",
      plan.error ?? "This removes the saved structure permanently.",
    );
    uiBindings.disabled("build-confirm-remove", !plan.ok);
    (
      this.confirm.querySelector("#build-confirm-cancel") as HTMLButtonElement
    ).focus({ preventScroll: true });
  }
  hideConfirmation(): void {
    this.confirm.hidden = true;
    this.confirmationOpen = false;
    document.body.classList.remove("build-confirm-open");
  }
  error(message: string): void {
    uiBindings.text("build-confirm-error", message);
  }
  private text(id: string, text: string): void {
    uiBindings.text(id, text);
  }
  dispose(): void {
    document.body.classList.remove("building-wheel-open");
    this.abort.abort();
    this.presentation.dispose();
    this.root.remove();
    this.confirm.remove();
    this.wheel.remove();
  }
}
