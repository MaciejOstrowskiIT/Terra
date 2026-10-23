import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import { ITEMS } from "../items/ItemRegistry";
import { itemIcon } from "./ItemIcons";

export const escapeUI = (value: unknown): string =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

export function materialRequirements(
  costs: readonly { itemId: string; quantity: number }[],
  available: (item: string) => number,
): string {
  return `<div class="material-requirements">${costs
    .map((c) => {
      const d = ITEMS[c.itemId],
        have = available(c.itemId);
      return `<div class="material-card ${have < c.quantity ? "missing" : "sufficient"}"><span>${itemIcon(d?.icon ?? "stone")}</span><div><small>${escapeUI(d?.name ?? c.itemId)}</small><strong>${have.toLocaleString("en-US")} <em>/ ${c.quantity}</em></strong></div></div>`;
    })
    .join("")}</div>`;
}

/** A lightweight equipment diagram; it shares the multiplayer avatar's block proportions. */
export class EquipmentPanel {
  readonly root = document.createElement("section");
  constructor(private store: WorldMutationStore) {
    this.root.className = "character-column";
    this.root.setAttribute("aria-label", "Character equipment and survival");
    this.root.innerHTML = `<div class="inventory-section-heading"><h2>Character</h2><span class="character-level"></span></div>
      <div class="equipment-portrait"><svg class="character-diagram" viewBox="0 0 140 230" role="img" aria-label="Character equipment diagram"><ellipse cx="70" cy="218" rx="43" ry="7" fill="#0005"/><path d="M28 65 15 80 17 139 34 140 40 83Z" fill="#344b34"/><path d="m42 125-5 78 23 2 13-65 4 65 23-2-5-78Z" fill="#4f5341"/><path d="M37 197h24v19H30v-11ZM78 197h23l9 9v10H78Z" fill="#574532"/><path d="m42 63-13 13 6 67 63 1 9-67-17-14Z" fill="#61704a"/><path d="m36 82-14 43 2 27 13 1 7-52M99 82l15 44-3 28-13-1-5-51" fill="#697651"/><path d="m23 143 14 2-1 16-12-2m74-14 13-1-1 16-11 1" fill="#bb9369"/><path d="m49 26 40-3 4 24-12 19H58L47 46Z" fill="#c7a177"/><path d="m43 31 3-15 33-7 18 14-3 17-11-15-27 5-4 22-8-9Z" fill="#483e2c"/><path d="m48 66 13 12-8 58-10-1M87 66l-9 13 11 57 9-1" stroke="#c0ac74" stroke-width="5" fill="none"/><path d="M39 127h57v11H39Z" fill="#453c2e"/><rect x="64" y="127" width="10" height="10" fill="#b59e67"/></svg><div class="equipment-slots"><div id="inventory-armor" class="inventory-grid" role="group" aria-label="Armor equipment slots"></div></div></div>
      <p id="armor-defense" class="equipment-defense"></p><details class="attribute-details"><summary>Derived attributes</summary><p id="character-attributes" class="item-facts"></p></details>
      <section class="survival-card"><h3>Survival status</h3>${["health", "stamina", "hunger", "thirst", "temperature"].map((k) => `<div class="survival-stat" data-stat="${k}"><span class="stat-icon" aria-hidden="true">${{ health: "♥", stamina: "ϟ", hunger: "◒", thirst: "◕", temperature: "♨" }[k]}</span><div><div><span>${k === "temperature" ? "Body temperature" : k[0].toUpperCase() + k.slice(1)}</span><strong></strong></div><progress max="100" value="0" aria-label="${k}"></progress></div></div>`).join("")}</section>`;
  }
  update(): void {
    const s = this.store.survival.stats;
    this.root.querySelector(".character-level")!.textContent =
      `LEVEL ${this.store.progression.level}`;
    const values = {
      health: [s.health, s.config.maxHealth],
      stamina: [s.stamina, s.config.maxStamina],
      hunger: [s.hunger, 100],
      thirst: [s.thirst, 100],
      temperature: [s.bodyTemperature, 45],
    };
    for (const [name, [value, max]] of Object.entries(values)) {
      const row = this.root.querySelector<HTMLElement>(
        `[data-stat="${name}"]`,
      )!;
      row.querySelector("strong")!.textContent =
        name === "temperature"
          ? `${value.toFixed(1)} °C`
          : `${Math.round(value)} / ${Math.round(max)}`;
      const bar = row.querySelector("progress")!;
      bar.max = max;
      bar.value = value;
      row.classList.toggle(
        "critical",
        name === "temperature" ? value < 35 || value > 39 : value / max < 0.25,
      );
    }
  }
}

/** Keep keyboard focus in an open workspace while retaining the game's TAB shortcut. */
export function containWorkspaceFocus(
  root: HTMLElement,
  event: KeyboardEvent,
): void {
  if (
    event.code !== "Tab" ||
    !(event.target instanceof HTMLElement) ||
    !/^(INPUT|SELECT|BUTTON|SUMMARY)$/.test(event.target.tagName)
  )
    return;
  if (event.target instanceof HTMLButtonElement && !event.shiftKey) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const nodes = [
    ...root.querySelectorAll<HTMLElement>(
      "button:not(:disabled), input:not(:disabled), select:not(:disabled), summary",
    ),
  ].filter((n) => n.getClientRects().length);
  const next =
    (nodes.indexOf(event.target) + (event.shiftKey ? -1 : 1) + nodes.length) %
    nodes.length;
  nodes[next]?.focus();
}
