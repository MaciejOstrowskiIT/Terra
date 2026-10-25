import {
  createCampfireView,
  mountCampfireWorkspace,
} from "../ui/react/features/campfire/CampfireWorkspace";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
export class CampfireUI {
  private root = document.createElement("section");
  isOpen = false;
  id = "";
  private elapsed = 1;
  private presentation: ReturnType<typeof mountCampfireWorkspace>;
  private notice =
    "Cooking pauses when the fire is out. Inputs and output remain here until collected.";
  constructor(
    private store: WorldMutationStore,
    private onClose: () => void,
  ) {
    this.root.id = "campfire-screen";
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", "Campfire");
    const actions: Record<string, () => boolean> = {
      "add-fuel": () => this.store.survival.addFuel(this.id),
      "toggle-fire": () => this.store.survival.toggleFire(this.id),
      "cook-mushroom": () => this.store.survival.cook(this.id, "mushrooms"),
      "boil-water": () => this.store.survival.cook(this.id, "dirty-water"),
      "cook-meat": () => this.store.survival.cook(this.id, "raw-meat"),
      "cook-small-meat": () =>
        this.store.survival.cook(this.id, "small-raw-meat"),
      "cancel-cooking": () => this.store.survival.takeFireItem(this.id, true),
      "collect-cooking": () => this.store.survival.takeFireItem(this.id),
    };
    this.presentation = mountCampfireWorkspace(
      this.root,
      onClose,
      (action, fish) => {
        const ok =
          action === "cook-fish"
            ? this.store.survival.cook(this.id, fish)
            : (actions[action]?.() ?? false);
        this.notice = ok
          ? "Campfire updated."
          : "Action unavailable. Check ingredients, pack space and fuel.";
        this.render();
      },
    );
    document.body.append(this.root);
  }
  show(id: string): void {
    this.id = id;
    this.isOpen = true;
    this.root.hidden = false;
    document.body.classList.add("campfire-open");
    this.render();
    this.root.querySelector<HTMLButtonElement>("#close-fire")?.focus({
      preventScroll: true,
    });
  }
  hide(): void {
    this.isOpen = false;
    this.root.hidden = true;
    document.body.classList.remove("campfire-open");
    void this.store.flush().catch(() => {});
  }
  update(dt: number): void {
    if (!this.isOpen) return;
    this.elapsed += dt;
    if (this.elapsed > 0.1) {
      this.elapsed = 0;
      this.render();
    }
  }
  private render(): void {
    const view = createCampfireView(this.store, this.id);
    if (!view) {
      this.onClose();
      return;
    }
    this.root.classList.toggle("burning", view.burning);
    this.presentation.render(view, this.notice);
  }
  dispose(): void {
    this.presentation.dispose();
    this.root.remove();
  }
}
