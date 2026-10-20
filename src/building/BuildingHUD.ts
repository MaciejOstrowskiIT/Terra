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
            : id === "triangle-foundation"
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
        : id === "triangle-foundation"
          ? "Triangle"
          : id === "storage-box"
            ? "Storage"
            : id === "foundation"
              ? "Foundation"
              : id.charAt(0).toUpperCase() + id.slice(1);
const category = (d: BuildingDefinition) =>
  d.category ??
  (d.foundation || d.id === "floor"
    ? "Floors"
    : d.id === "stairs"
      ? "Vertical Access"
      : ["door", "doorway"].includes(d.id)
        ? "Doors & Hatches"
        : "Structures");
export class BuildingHUD {
  readonly root = document.createElement("section");
  readonly debug = document.createElement("pre");
  private confirm = document.createElement("section");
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
    controls: { rotate: () => void; height: (direction: number) => void },
  ) {
    this.root.id = "building-hud";
    this.root.hidden = true;
    this.root.setAttribute("aria-label", "Base building");
    this.root.innerHTML = `<div class="build-heading"><span class="build-eyebrow">TERRA / HOMESTEAD</span><button id="build-rotate" aria-label="Rotate structure (R)">Rotate <kbd>R</kbd> · <span id="build-rotation">0°</span></button><button id="build-demolition">Demolish <kbd>V</kbd></button><button id="build-exit" aria-label="Exit building mode">×</button></div><div class="build-piece-title"><h2 id="build-piece-name"></h2><span id="build-piece-detail"></span><div id="build-height"><button id="build-lower" aria-label="Lower foundation 10 cm" title="PageDown / Shift + wheel down">−</button><span id="build-height-value"></span><button id="build-raise" aria-label="Raise foundation 10 cm" title="PageUp / Shift + wheel up">+</button></div></div><div id="build-palette" aria-label="Building pieces"></div><div class="build-placement"><strong id="build-status"></strong><span id="build-cost"></span></div><div class="build-hint"><span><b>LMB</b> place · <b>R</b> rotate · <b>Wheel</b> select</span><span id="build-height-hint"></span><span><b>RMB / ESC / B</b> cancel</span></div>`;
    this.confirm.id = "building-confirmation";
    this.confirm.hidden = true;
    this.confirm.setAttribute("role", "alertdialog");
    this.confirm.setAttribute("aria-label", "Confirm demolition");
    this.confirm.innerHTML = `<div><span class="build-eyebrow">DELIBERATE DEMOLITION</span><h2>Take this structure down?</h2><p id="build-confirm-description"></p><p id="build-confirm-refund"></p><p id="build-confirm-error"></p><div><button id="build-confirm-cancel">Keep structure</button><button id="build-confirm-remove">Demolish & refund</button></div></div>`;
    this.debug.id = "building-debug";
    this.debug.setAttribute("aria-label", "Building diagnostics");
    document.getElementById("developer-panel")!.append(this.debug);
    document.body.append(this.root, this.confirm);
    const opts = { signal: this.abort.signal };
    const tabs = document.createElement("nav");
    tabs.className = "build-categories";
    tabs.setAttribute("aria-label", "Building categories");
    for (const name of [
      "All",
      "Floors",
      "Vertical Access",
      "Doors & Hatches",
      "Structures",
    ]) {
      const b = document.createElement("button");
      b.textContent = name;
      b.dataset.buildCategory = name;
      b.setAttribute("aria-pressed", String(name === this.category));
      b.addEventListener(
        "click",
        () => {
          this.category = name;
          this.filterPalette();
          const index = buildingRegistry
            .buildable()
            .findIndex((d) => name === "All" || category(d) === name);
          if (index >= 0) onSelect(index);
        },
        opts,
      );
      tabs.append(b);
    }
    this.root.querySelector("#build-palette")!.before(tabs);
    buildingRegistry.buildable().forEach((d, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("aria-label", `Build ${d.name}`);
      b.title = d.name;
      b.dataset.piece = d.id;
      b.dataset.category = category(d);
      b.innerHTML = symbol(d.model ?? d.id) + `<span>${shortName(d.id)}</span>`;
      b.addEventListener("click", () => onSelect(i), opts);
      this.root.querySelector("#build-palette")!.append(b);
    });
    this.root
      .querySelector("#build-demolition")!
      .addEventListener("click", onDemo, opts);
    this.root
      .querySelector("#build-exit")!
      .addEventListener("click", onExit, opts);
    this.root
      .querySelector("#build-rotate")!
      .addEventListener("click", controls.rotate, opts);
    this.root
      .querySelector("#build-lower")!
      .addEventListener("click", () => controls.height(-1), opts);
    this.root
      .querySelector("#build-raise")!
      .addEventListener("click", () => controls.height(1), opts);
    this.confirm
      .querySelector("#build-confirm-cancel")!
      .addEventListener("click", onCancel, opts);
    this.confirm
      .querySelector("#build-confirm-remove")!
      .addEventListener("click", onConfirm, opts);
  }
  show(active: boolean): void {
    this.root.hidden = !active;
    document.body.classList.toggle("building-mode", active);
  }
  private filterPalette(): void {
    for (const b of this.root.querySelectorAll<HTMLButtonElement>(
      "[data-piece]",
    ))
      b.hidden =
        this.category !== "All" && b.dataset.category !== this.category;
    for (const b of this.root.querySelectorAll<HTMLButtonElement>(
      "[data-build-category]",
    ))
      b.setAttribute(
        "aria-pressed",
        String(b.dataset.buildCategory === this.category),
      );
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
  ): void {
    if (index !== this.selected) {
      if (this.category !== "All" && this.category !== category(definition)) {
        this.category = category(definition);
        this.filterPalette();
      }
      this.selected = index;
      const buttons = this.root.querySelectorAll("button[data-piece]");
      buttons.forEach((b, i) => b.classList.toggle("selected", i === index));
      (buttons[index] as HTMLElement)?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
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
    (this.root.querySelector("#build-height") as HTMLElement).hidden = !height;
    (this.root.querySelector("#build-piece-detail") as HTMLElement).hidden =
      height;
    this.text(
      "build-height-value",
      snapped ? "Height matched" : `Lift +${lift.toFixed(1)} m`,
    );
    this.text("build-height-hint", height ? "PgUp / PgDn · height" : "");
    (this.root.querySelector("#build-lower") as HTMLButtonElement).disabled =
      Boolean(snapped) || lift <= 0;
    (this.root.querySelector("#build-raise") as HTMLButtonElement).disabled =
      Boolean(snapped) || lift >= 0.6;
    (this.root.querySelector("#build-rotate") as HTMLButtonElement).disabled =
      demolishing;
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
    this.confirm.querySelector("#build-confirm-description")!.textContent = p
      ? `${buildingRegistry.get(p.type)!.name} · ${p.health} / ${buildingRegistry.get(p.type)!.health} durability. ${Math.max(0, plan.affected.length - 1)} dependent piece(s) will collapse without refunds.`
      : "Structure unavailable.";
    this.confirm.querySelector("#build-confirm-refund")!.textContent =
      "Refund: " +
      (plan.refund
        .map((c) => `${c.quantity} ${ITEMS[c.itemId]?.name ?? c.itemId}`)
        .join(", ") || "none");
    this.confirm.querySelector("#build-confirm-error")!.textContent =
      plan.error ?? "This removes the saved structure permanently.";
    (
      this.confirm.querySelector("#build-confirm-remove") as HTMLButtonElement
    ).disabled = !plan.ok;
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
    this.confirm.querySelector("#build-confirm-error")!.textContent = message;
  }
  private text(id: string, text: string): void {
    this.root.querySelector(`#${id}`)!.textContent = text;
  }
  dispose(): void {
    this.abort.abort();
    this.root.remove();
    this.confirm.remove();
    this.debug.remove();
  }
}
