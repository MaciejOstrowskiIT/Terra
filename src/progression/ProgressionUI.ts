import "./progression.css";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import {
  skillRegistry,
  perkRegistry,
  attributeKeys,
} from "./ProgressionRegistry";
import { XP_THRESHOLDS } from "./ProgressionService";
import { itemMaximum } from "../crafting/EquipmentStats";
import { itemRegistry } from "../items/ItemRegistry";
import { bindProgressionDiagnostics } from "./ProgressionDiagnostics";
const escape = (s: unknown) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export class ProgressionUI {
  readonly root = document.createElement("section");
  private toast = document.createElement("div");
  private launcher = document.createElement("button");
  private abort = new AbortController();
  private unsubscribe: () => void;
  private unbind: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private selected = "terra:woodcutting";
  private lastLevel: number;
  private lastXP = 0;
  private seed = "";
  private inventoryRevision = -1;
  private selectedSlot = -1;
  isOpen = false;
  constructor(
    private store: WorldMutationStore,
    private close: () => void,
    toggle: () => void,
    private multiplayer = false,
  ) {
    this.root.className = "progression-screen";
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", "Character skills and perks");
    this.toast.className = "progression-toast";
    this.toast.hidden = true;
    this.toast.setAttribute("role", "status");
    this.launcher.className = "progression-launcher";
    this.launcher.textContent = "Skills · K";
    this.launcher.addEventListener("click", toggle, {
      signal: this.abort.signal,
    });
    document.body.append(this.root, this.toast, this.launcher);
    this.lastLevel = store.progression.level;
    this.unbind = bindProgressionDiagnostics(store.progression);
    this.unsubscribe = store.progression.subscribe(() => this.changed());
    this.root.addEventListener(
      "click",
      (event) => {
        const b = (event.target as HTMLElement).closest<HTMLButtonElement>(
          "button",
        );
        if (!b) return;
        if (b.dataset.close) close();
        if (b.dataset.skill) {
          this.selected = b.dataset.skill;
          this.render();
        }
        if (b.dataset.perk) {
          const r = store.progression.unlock(b.dataset.perk);
          if (!r.ok) this.notify(r.error ?? "Perk unavailable");
        }
        if (import.meta.env.DEV && !multiplayer && b.dataset.grant) {
          const d = skillRegistry.get(this.selected);
          if (d)
            store.progression.award(
              d.activities[0],
              100,
              `dev:${store.progression.revision}`,
              store.survival.state.realElapsed,
            );
        }
      },
      { signal: this.abort.signal },
    );
    this.root.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Tab") return;
        event.preventDefault();
        event.stopPropagation();
        const buttons = [
          ...this.root.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ),
        ];
        const current = buttons.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        buttons[
          (current + (event.shiftKey ? -1 : 1) + buttons.length) %
            buttons.length
        ]?.focus();
      },
      { signal: this.abort.signal },
    );
  }
  private changed(): void {
    const p = this.store.progression;
    let totalXP = 0;
    for (const d of skillRegistry.all()) totalXP += p.xpOf(d.id);
    if (
      this.seed === this.store.seed &&
      this.lastXP > 0 &&
      p.level > this.lastLevel
    )
      this.notify(
        `Character level ${p.level} · ${p.points} perk points available`,
      );
    else if (
      this.seed === this.store.seed &&
      this.lastXP > 0 &&
      totalXP > this.lastXP
    ) {
      const event = p.events.at(-1);
      this.notify(
        event
          ? `+${event.xp} ${skillRegistry.get(event.skill)?.name ?? "Skill"} XP · level ${event.level}`
          : `+${totalXP - this.lastXP} skill XP`,
      );
    }
    this.lastLevel = p.level;
    this.lastXP = totalXP;
    this.seed = this.store.seed;
    this.launcher.textContent = `Lv ${p.level} · Skills K${p.points ? ` · ${p.points} points` : ""}`;
    if (this.isOpen) this.render();
  }
  notify(message: string): void {
    this.toast.textContent = message;
    this.toast.hidden = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.toast.hidden = true;
    }, 3200);
  }
  show(): void {
    this.isOpen = true;
    this.root.hidden = false;
    this.render();
    this.root.querySelector<HTMLButtonElement>("[data-close]")?.focus();
  }
  hide(): void {
    this.isOpen = false;
    this.root.hidden = true;
  }
  update(): void {
    if (
      this.isOpen &&
      (this.inventoryRevision !== this.store.inventory.revision ||
        this.selectedSlot !== this.store.selectedSlot)
    )
      this.render();
  }
  private render(): void {
    const previousFocus = document.activeElement;
    const ownedFocus =
      previousFocus instanceof HTMLElement && this.root.contains(previousFocus);
    const focusData = ownedFocus
      ? previousFocus.closest("button")?.dataset
      : undefined;
    const diagnosticsOpen = this.root.querySelector("details")?.open ?? false;
    const p = this.store.progression,
      a = this.store.attributes;
    this.inventoryRevision = this.store.inventory.revision;
    this.selectedSlot = this.store.selectedSlot;
    const cards = skillRegistry
      .all()
      .map((d) => {
        const level = p.levelOf(d.id),
          xp = p.xpOf(d.id),
          base = XP_THRESHOLDS[level - 1],
          next = XP_THRESHOLDS[Math.min(99, level)];
        const fraction = level === 100 ? 1 : (xp - base) / (next - base);
        return `<button class="skill-card ${this.selected === d.id ? "selected" : ""}" data-skill="${escape(d.id)}" aria-pressed="${this.selected === d.id}"><span>${escape(d.name)}<strong>${level}<small> / 100</small></strong></span><progress value="${fraction}" max="1" aria-label="${escape(d.name)} experience"></progress><small>${level === 100 ? "Mastered" : `${xp - base} / ${next - base} XP`}</small></button>`;
      })
      .join("");
    const definition = skillRegistry.get(this.selected);
    const perks = perkRegistry
      .all()
      .filter((d) => d.skill === this.selected)
      .map((d) => {
        const lock = p.perkLock(d.id),
          rank = p.rank(d.id);
        return `<article class="perk-node ${rank ? "unlocked" : ""}"><p class="perk-path">${d.prerequisites.length ? d.prerequisites.map((r) => `${escape(perkRegistry.get(r.id)?.name)} rank ${r.rank} →`).join(" ") : "Start of branch"}</p><h3>${escape(d.name)} <span>${rank} / ${d.ranks}</span></h3><p>${escape(d.description)}</p><p class="perk-effect">${Object.entries(
          d.bonuses,
        )
          .map(
            ([k, n]) =>
              `+${["health", "stamina", "oxygen"].includes(k) ? n : Math.round(n * 100) + "%"} ${k} / rank`,
          )
          .join(
            " · ",
          )}</p><button data-perk="${escape(d.id)}" ${lock ? "disabled" : ""}>${escape(lock ?? `Unlock rank ${rank + 1} · ${d.cost} point`)}</button></article>`;
      })
      .join("");
    const armor = [37, 38, 39, 30 + this.store.selectedSlot]
      .map((slot, index) => {
        const item = this.store.inventory.get(slot),
          d = item && itemRegistry.get(item.itemId);
        return `<div><span>${["Head", "Chest", "Legs", "Weapon / tool"][index]}</span><b>${escape(d?.name ?? "Empty")}</b><small>${item?.durability !== undefined ? `Durability ${Math.ceil(item.durability)} / ${itemMaximum(item)}` : "—"}</small></div>`;
      })
      .join("");
    this.root.innerHTML = `<div class="progression-shell"><header><div><span class="progression-eyebrow">TERRA / YOUR JOURNEY</span><h1>Practice. Adapt. Survive.</h1><p>Character level <b>${p.level} / 50</b> · <b>${p.points}</b> perk points · 1 point per level · 3 skill levels per character level</p></div><button data-close="1" aria-label="Close skills">Close · K / Esc</button></header><div class="progression-layout"><section><h2>Learning by doing <small>${skillRegistry.all().length} disciplines</small></h2><div class="skill-grid">${cards}</div></section><section class="perk-tree"><h2>${escape(definition?.name ?? "Perks")} <small>PERK TREE</small></h2><p>${escape(definition?.description ?? "")}</p>${perks || "<p>This mod skill has no perks yet.</p>"}<div class="perk-dependencies">${perkRegistry
      .all()
      .filter((d) =>
        d.prerequisites.some(
          (r) => perkRegistry.get(r.id)?.skill === this.selected,
        ),
      )
      .map(
        (d) =>
          `<button data-skill="${escape(d.skill)}">Next branch → ${escape(d.name)}</button>`,
      )
      .join(
        "",
      )}</div></section><aside><h2>Character</h2><dl>${attributeKeys.map((k) => `<div><dt>${k === "movement" ? "Movement speed" : k === "harvesting" ? "Harvesting efficiency" : k === "crafting" ? "Crafting speed" : k === "armor" ? "Additional armor" : k}</dt><dd>${k === "armor" ? Math.round(a[k] * 100) + "%" : ["damage", "movement", "harvesting", "crafting"].includes(k) ? a[k].toFixed(2) + "×" : Math.round(a[k])}</dd></div>`).join("")}<div><dt>Weapon base damage</dt><dd>${a.weaponDamage.toFixed(1)}</dd></div><div><dt>Equipment armor average</dt><dd>${Math.round(a.armorRating * 100)}%</dd></div></dl><h2>Equipment</h2><div class="progression-equipment">${armor}</div><p class="progression-note">Equip armor and change weapons in TAB. Armor still protects by hit location and damage type. XP requires successful actions; empty swings, cancelled jobs and standing against a wall give none.</p>${import.meta.env.DEV ? `<details><summary>Progression diagnostics</summary><pre>${escape(JSON.stringify(p.metrics, null, 2))}</pre><p>Recent XP events: ${p.events.length} / 64</p>${!this.multiplayer ? '<button data-grant="1">DEV: +100 XP to selected skill (saved)</button>' : "<p>XP grants are disabled in multiplayer.</p>"}</details>` : ""}</aside></div><footer>K / Esc to return · Progress stays with this character · ${this.multiplayer ? "Server authoritative" : "Local world save"}</footer></div>`;
    const diagnostics = this.root.querySelector("details");
    if (diagnostics) diagnostics.open = diagnosticsOpen;
    if (ownedFocus) {
      const buttons = [
        ...this.root.querySelectorAll<HTMLButtonElement>(
          "button:not(:disabled)",
        ),
      ];
      const next = buttons.find((b) =>
        focusData?.skill
          ? b.dataset.skill === focusData.skill
          : focusData?.perk
            ? b.dataset.perk === focusData.perk
            : focusData?.grant
              ? !!b.dataset.grant
              : !!b.dataset.close,
      );
      (next ?? buttons[0])?.focus({ preventScroll: true });
    }
  }
  dispose(): void {
    this.abort.abort();
    this.unsubscribe();
    this.unbind();
    if (this.timer) clearTimeout(this.timer);
    this.root.remove();
    this.toast.remove();
    this.launcher.remove();
  }
}
