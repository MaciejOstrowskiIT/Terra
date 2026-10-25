import "./progression.css";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import { skillRegistry } from "./ProgressionRegistry";
import { bindProgressionDiagnostics } from "./ProgressionDiagnostics";
import { SkillsStore } from "../ui/react/features/skills/SkillsStore";
import {
  progressionDetails,
  mountProgressionWindow,
} from "../ui/react/features/skills/ProgressionWindow";
import { containWorkspaceFocus } from "../ui/WorkspaceParts";
export class ProgressionUI {
  readonly root = document.createElement("section");
  private skills: SkillsStore;
  private presentation: ReturnType<typeof mountProgressionWindow>;
  private abort = new AbortController();
  private unsubscribe: () => void;
  private unbind: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private lastLevel: number;
  private lastXP = 0;
  private seed = "";
  private inventoryRevision = -1;
  private selectedSlot = -1;
  isOpen = false;
  constructor(
    private store: WorldMutationStore,
    close: () => void,
    toggle: () => void,
    multiplayer = false,
  ) {
    this.root.className = "progression-screen";
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", "Character skills and perks");
    this.skills = new SkillsStore(store.progression);
    this.presentation = mountProgressionWindow(
      this.root,
      this.skills,
      close,
      toggle,
      import.meta.env.DEV && !multiplayer
        ? (skill) => {
            const definition = skillRegistry.get(skill);
            if (definition)
              store.progression.award(
                definition.activities[0],
                100,
                "dev:" + store.progression.revision,
                store.survival.state.realElapsed,
              );
          }
        : undefined,
    );
    document.body.append(this.root);
    this.lastLevel = store.progression.level;
    this.unbind = bindProgressionDiagnostics(store.progression);
    this.unsubscribe = store.progression.subscribe(() => this.changed());
    this.root.addEventListener(
      "keydown",
      (event) => containWorkspaceFocus(this.root, event),
      { signal: this.abort.signal },
    );
  }
  private changed(): void {
    const p = this.store.progression;
    let total = 0;
    for (const d of skillRegistry.all()) total += p.xpOf(d.id);
    if (
      this.seed === this.store.seed &&
      this.lastXP > 0 &&
      p.level > this.lastLevel
    )
      this.notify(
        "Character level " +
          p.level +
          " · " +
          p.points +
          " perk points available",
      );
    else if (
      this.seed === this.store.seed &&
      this.lastXP > 0 &&
      total > this.lastXP
    ) {
      const event = p.events.at(-1);
      this.notify(
        event
          ? "+" +
              event.xp +
              " " +
              (skillRegistry.get(event.skill)?.name ?? "Skill") +
              " XP · level " +
              event.level
          : "+" + (total - this.lastXP) + " skill XP",
      );
    }
    this.lastLevel = p.level;
    this.lastXP = total;
    this.seed = this.store.seed;
    this.presentation.patch({
      launcher:
        "Lv " +
        p.level +
        " · Skills K" +
        (p.points ? " · " + p.points + " points" : ""),
    });
    if (this.isOpen) this.render();
  }
  notify(message: string): void {
    this.presentation.patch({ toast: message });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.presentation.patch({ toast: "" }), 3200);
  }
  show(): void {
    this.isOpen = true;
    this.root.hidden = false;
    this.render();
    this.root.querySelector<HTMLButtonElement>("button")?.focus();
  }
  hide(): void {
    this.isOpen = false;
    this.root.hidden = true;
    this.presentation.patch({ open: false });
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
    this.inventoryRevision = this.store.inventory.revision;
    this.selectedSlot = this.store.selectedSlot;
    this.presentation.patch({
      open: this.isOpen,
      details: progressionDetails(this.store),
    });
  }
  dispose(): void {
    this.abort.abort();
    this.unsubscribe();
    this.unbind();
    clearTimeout(this.timer);
    this.presentation.dispose();
    this.skills.dispose();
    this.root.remove();
  }
}
