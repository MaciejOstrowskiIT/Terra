import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import { EFFECTS, EFFECT_DETAILS } from "./StatusEffects";
import { survivalWarning } from "./SurvivalWarnings";
export class SurvivalUI {
  private death = document.createElement("section");
  private vitals = document.createElement("div");
  private detail = document.createElement("div");
  private elapsed = 1;
  private wasDead = false;
  private warning = document.createElement("div");
  private overlayWarning = document.createElement("div");
  private warningKey = "";
  constructor(
    private store: WorldMutationStore,
    onRespawn: () => void,
  ) {
    for (const node of [this.warning, this.overlayWarning]) {
      node.className = "survival-warning";
      node.hidden = true;
      node.setAttribute("role", "status");
      node.setAttribute("aria-live", "polite");
      node.setAttribute("aria-atomic", "true");
      node.innerHTML = "<strong></strong><span></span><small></small>";
    }
    this.warning.id = "survival-damage-warning";
    document
      .getElementById("health-bar")!
      .closest(".vital")!
      .after(this.warning);
    document
      .getElementById("health-bar")!
      .parentElement!.setAttribute("aria-describedby", this.warning.id);
    this.overlayWarning.id = "survival-overlay-warning";
    document.body.append(this.overlayWarning);
    this.vitals.className = "needs-vitals";
    this.vitals.innerHTML = `<div class="needs-clock"><span id="world-clock"></span><span id="body-temperature"></span></div>${[
      ["hunger", "HUNGER"],
      ["thirst", "THIRST"],
    ]
      .map(
        ([id, label]) =>
          `<div class="vital ${id}"><div class="vital-label"><span>${label}</span><strong id="${id}-value"></strong></div><div class="vital-track" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100"><div id="${id}-bar"></div></div></div>`,
      )
      .join(
        "",
      )}<div id="status-effects" aria-label="Active status effects"></div><div id="use-progress" hidden>Using supplies… <progress max=".85"></progress></div>`;
    document
      .querySelector(".survival-hud .survival-controls")!
      .before(this.vitals);
    this.detail.className = "survival-detail";
    document
      .querySelector("#inventory-screen .pack-column")!
      .append(this.detail);
    this.death.id = "death-screen";
    this.death.hidden = true;
    this.death.setAttribute("role", "dialog");
    this.death.setAttribute("aria-modal", "true");
    this.death.setAttribute("aria-label", "You have died");
    this.death.innerHTML =
      '<div class="death-card"><span class="inventory-eyebrow">TERRA / ANOTHER CHANCE</span><div class="death-mark">✳</div><h1>The wild carries on<span>.</span></h1><p id="death-reason"></p><div class="death-coordinates"></div><p class="death-loot"></p><button class="survival-primary" id="respawn-player">Begin again <span>↗</span></button><small id="respawn-destination"></small></div>';
    this.death.querySelector("button")!.addEventListener("click", onRespawn);
    document.body.append(this.death);
  }
  update(dt: number): void {
    this.elapsed += dt;
    if (this.elapsed < 0.1) return;
    this.elapsed = 0;
    const v = this.store.survival,
      s = v.stats;
    for (const id of ["hunger", "thirst"] as const) {
      const n = Math.round(s[id]);
      this.vitals.querySelector(`#${id}-value`)!.textContent = `${n} / 100`;
      const bar = this.vitals.querySelector<HTMLElement>(`#${id}-bar`)!;
      bar.style.transform = `scaleX(${n / 100})`;
      bar.parentElement!.setAttribute("aria-valuenow", String(n));
      bar.parentElement!.classList.toggle("critical", n < 15);
    }
    const h = Math.floor(v.hour),
      m = Math.floor((v.hour % 1) * 60);
    this.vitals.querySelector("#world-clock")!.textContent =
      `DAY ${Math.floor((v.state.elapsed + 9 * 3600) / 86400) + 1} · ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    this.vitals.querySelector("#body-temperature")!.textContent =
      `Body ${s.bodyTemperature.toFixed(1)} °C`;
    const warning = survivalWarning(
        s.bodyTemperature,
        v.effects.active,
        v.needsEnabled,
        v.dead,
      ),
      key = JSON.stringify(warning);
    if (key !== this.warningKey) {
      this.warningKey = key;
      for (const node of [this.warning, this.overlayWarning]) {
        node.dataset.severity = warning?.severity ?? "";
        node.querySelector("strong")!.textContent = warning?.title ?? "";
        node.querySelector("span")!.textContent = warning?.detail ?? "";
        node.querySelector("small")!.textContent = warning?.hint ?? "";
      }
    }
    this.warning.hidden = !warning;
    const overlayHeader = document.querySelector<HTMLElement>(
      "body.inventory-open #inventory-screen .inventory-header,body.container-open #container-screen .inventory-header,body.campfire-open #campfire-screen .fire-card > header",
    );
    if (
      overlayHeader &&
      overlayHeader.nextElementSibling !== this.overlayWarning
    )
      overlayHeader.after(this.overlayWarning);
    this.overlayWarning.hidden = !warning || !overlayHeader;
    document
      .getElementById("health-bar")!
      .classList.toggle("environment-damage", warning?.severity === "damage");
    const effects = v.effects.active
      .map(
        (e) =>
          `<span class="effect ${EFFECTS[e.id].damage ? "harmful" : ""}" title="${EFFECT_DETAILS[e.id].description}">${EFFECT_DETAILS[e.id].icon} ${EFFECTS[e.id].label}${e.id === "food-poisoning" ? ` · ${Math.ceil(e.remaining)}s` : ""}</span>`,
      )
      .join("");
    const badges = this.vitals.querySelector("#status-effects")!;
    if (badges.innerHTML !== effects) badges.innerHTML = effects;
    const use = this.vitals.querySelector<HTMLElement>("#use-progress")!;
    use.hidden = v.useRemaining <= 0;
    (use.querySelector("progress") as HTMLProgressElement).value =
      0.85 - v.useRemaining;
    if (!document.getElementById("inventory-screen")!.hidden)
      this.detail.innerHTML = `<span class="inventory-eyebrow">YOUR CONDITION</span><div><b>${Math.round(s.health)} health</b><b>${Math.round(s.stamina)} stamina</b><b>${Math.round(s.hunger)} hunger</b><b>${Math.round(s.thirst)} thirst</b><b>${s.bodyTemperature.toFixed(1)} °C body</b><b>${Math.round(s.wetness)}% wet</b></div><p>${v.useRemaining > 0 ? `Using supplies… ${Math.round((1 - v.useRemaining / 0.85) * 100)}% · ` : ""}Air ${v.ambient.toFixed(1)} °C · ${v.sheltered ? "Enclosed shelter" : "Exposed"} · Fire warmth +${v.heat.toFixed(1)} °C</p><div>${effects || "<span>No active effects · Keep food and water close.</span>"}</div>`;
    this.death.hidden = !v.dead;
    document.body.classList.toggle("player-dead", v.dead);
    if (v.dead) {
      this.death.querySelector("#death-reason")!.textContent =
        `${v.state.deathReason}. Your journey is not over.`;
      const p = v.state.deathPosition;
      this.death.querySelector(".death-coordinates")!.textContent = p
        ? `LAST SEEN  /  ${p.map((n) => n.toFixed(0)).join(" · ")}`
        : "";
      this.death.querySelector(".death-loot")!.textContent = v.state.corpseId
        ? "Your belongings are waiting in a pack where you fell. Return and press E to recover them."
        : "Your pack was empty. A fresh start awaits.";
      this.death.querySelector("#respawn-destination")!.textContent =
        v.respawnPosition()
          ? "Respawn at your bound sleeping bag"
          : "Respawn at a safe starting point";
      if (!this.wasDead)
        (this.death.querySelector("button") as HTMLButtonElement).focus({
          preventScroll: true,
        });
    }
    this.wasDead = v.dead;
  }
  dispose(): void {
    this.death.remove();
    this.vitals.remove();
    this.detail.remove();
    this.warning.remove();
    this.overlayWarning.remove();
  }
}
