import { COOKING_RECIPES } from "./CookingRecipes";
import { ITEMS } from "../items/ItemRegistry";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
export class CampfireUI {
  private root = document.createElement("section");
  isOpen = false;
  id = "";
  private elapsed = 1;
  constructor(
    private store: WorldMutationStore,
    private onClose: () => void,
  ) {
    this.root.id = "campfire-screen";
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-modal", "true");
    this.root.setAttribute("aria-label", "Campfire");
    this.root.innerHTML = `<div class="fire-card"><header><div><span class="inventory-eyebrow">TERRA / A LITTLE WARMTH</span><h1>Tend the fire<span>.</span></h1></div><button id="close-fire">ESC ×</button></header><div class="fire-symbol">♨</div><div class="fire-summary"><strong id="fire-state"></strong><span id="fire-fuel"></span></div><div class="fire-actions"><button id="add-fuel">Add wood <small>+30 game minutes</small></button><button id="toggle-fire"></button></div><div class="fire-cooking"><span class="inventory-eyebrow">COOKING / ONE ITEM AT A TIME</span><h3 id="cooking-state"></h3><progress id="cooking-progress" max="1"></progress><div class="fire-actions"><button id="cook-mushroom">Cook mushroom</button><button id="boil-water">Boil water flask</button></div><div class="fire-actions"><button id="cook-meat">Cook meat</button><button id="cook-small-meat">Cook small meat</button></div><div class="fire-actions"><button id="cancel-cooking">Cancel & return input</button><button id="collect-cooking">Collect output</button></div></div><p id="fire-notice" role="status">Cooking pauses when the fire is out. Inputs and output remain here until collected.</p><footer>One wood burns for 30 game minutes. Cooking takes 4–8 game minutes. The world pauses while you are away.</footer></div>`;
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
    const fishRow = document.createElement("div");
    fishRow.className = "fire-actions";
    const fishLabel = document.createElement("label");
    fishLabel.textContent = "Fish to cook";
    const fishSelect = document.createElement("select");
    fishSelect.id = "fish-input";
    fishSelect.setAttribute("aria-label", "Fish to cook");
    for (const recipe of Object.values(COOKING_RECIPES).filter(
      (r) => r.output === "cooked-fish",
    )) {
      const option = document.createElement("option");
      option.value = recipe.input;
      option.textContent = ITEMS[recipe.input]?.name ?? recipe.input;
      fishSelect.append(option);
    }
    fishLabel.append(fishSelect);
    const cookFish = document.createElement("button");
    cookFish.id = "cook-fish";
    cookFish.textContent = "Cook selected fish";
    fishRow.append(fishLabel, cookFish);
    this.root.querySelector(".fire-cooking")!.append(fishRow);
    actions["cook-fish"] = () =>
      this.store.survival.cook(this.id, fishSelect.value);
    for (const [id, action] of Object.entries(actions))
      this.root.querySelector(`#${id}`)!.addEventListener("click", () => {
        this.text(
          "fire-notice",
          action()
            ? "Campfire updated."
            : "Action unavailable. Check ingredients, pack space and fuel.",
        );
        this.render();
      });
    this.root.querySelector("#close-fire")!.addEventListener("click", onClose);
    document.body.append(this.root);
  }
  show(id: string): void {
    this.id = id;
    this.isOpen = true;
    this.root.hidden = false;
    document.body.classList.add("campfire-open");
    this.render();
    (this.root.querySelector("#close-fire") as HTMLButtonElement).focus({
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
  private text(id: string, value: string): void {
    this.root.querySelector(`#${id}`)!.textContent = value;
  }
  private render(): void {
    const p = this.store.buildings.get(this.id);
    if (!p) {
      this.onClose();
      return;
    }
    const f = this.store.survival.fire(this.id),
      output = p.container?.slots[1],
      input = p.container?.slots[0];
    this.text("fire-state", p.lit ? "FIRE BURNING" : "FIRE OUT");
    this.root.classList.toggle("burning", p.lit);
    this.text("fire-fuel", `${Math.ceil(f.fuel / 60)} game minutes of fuel`);
    this.text("toggle-fire", p.lit ? "Extinguish" : "Light fire");
    this.text(
      "cooking-state",
      output
        ? `${ITEMS[output.itemId]?.name ?? "Food"} · ready to collect`
        : f.job
          ? `${COOKING_RECIPES[input?.itemId ?? ""]?.label ?? "Cooking"} · ${Math.ceil(f.job.remaining / 60)} game minutes${!p.lit ? " · paused" : ""}`
          : input
            ? "Input waiting · collect to continue"
            : "A safe meal starts here.",
    );
    (
      this.root.querySelector("#cooking-progress") as HTMLProgressElement
    ).value = f.job ? 1 - f.job.remaining / f.job.total : output ? 1 : 0;
    for (const id of [
      "cook-mushroom",
      "boil-water",
      "cook-meat",
      "cook-small-meat",
    ])
      (this.root.querySelector(`#${id}`) as HTMLButtonElement).disabled =
        Boolean(f.job || output || input);
    (this.root.querySelector("#cancel-cooking") as HTMLButtonElement).disabled =
      !input;
    (
      this.root.querySelector("#collect-cooking") as HTMLButtonElement
    ).disabled = !output;
    (this.root.querySelector("#cook-fish") as HTMLButtonElement).disabled =
      Boolean(f.job || output || input);
    (this.root.querySelector("#toggle-fire") as HTMLButtonElement).disabled =
      !p.lit && f.fuel <= 0;
  }
  dispose(): void {
    this.root.remove();
  }
}
