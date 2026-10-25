import { useState, useSyncExternalStore } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { flushSync } from "react-dom";
import type { WorldMutationStore } from "../../../../persistence/WorldMutationStore";
import { COOKING_RECIPES } from "../../../../survival/CookingRecipes";
import { ITEMS } from "../../../../items/ItemRegistry";
import { ViewStore } from "../../bridge/ViewStore";

export function createCampfireView(store: WorldMutationStore, id: string) {
  const piece = store.buildings.get(id);
  if (!piece) return null;
  const fire = store.survival.fire(id);
  const input = piece.container?.slots[0],
    output = piece.container?.slots[1];
  return {
    burning: piece.lit,
    fuel: `${Math.ceil(fire.fuel / 60)} game minutes of fuel`,
    cooking: output
      ? `${ITEMS[output.itemId]?.name ?? "Food"} · ready to collect`
      : fire.job
        ? `${COOKING_RECIPES[input?.itemId ?? ""]?.label ?? "Cooking"} · ${Math.ceil(fire.job.remaining / 60)} game minutes${!piece.lit ? " · paused" : ""}`
        : input
          ? "Input waiting · collect to continue"
          : "A safe meal starts here.",
    progress: fire.job
      ? Math.min(
          1,
          Math.max(0, 1 - fire.job.remaining / Math.max(1, fire.job.total)),
        )
      : output
        ? 1
        : 0,
    busy: !!(fire.job || output || input),
    canCancel: !!input,
    canCollect: !!output,
    canToggle: piece.lit || fire.fuel > 0,
    fish: Object.values(COOKING_RECIPES)
      .filter((r) => r.output === "cooked-fish")
      .map((r) => ({ id: r.input, name: ITEMS[r.input]?.name ?? r.input })),
  };
}
export type CampfireView = NonNullable<ReturnType<typeof createCampfireView>>;
export type CampfireAction =
  | "add-fuel"
  | "toggle-fire"
  | "cook-mushroom"
  | "boil-water"
  | "cook-meat"
  | "cook-small-meat"
  | "cancel-cooking"
  | "collect-cooking"
  | "cook-fish";
export function CampfireWorkspace({
  store,
  onClose,
  onAction,
}: {
  store: ViewStore<{ view: CampfireView | null; notice: string }>;
  onClose: () => void;
  onAction: (action: CampfireAction, fish: string) => void;
}) {
  const { view, notice } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const [fish, setFish] = useState("");
  if (!view) return null;
  const selectedFish = view.fish.some((f) => f.id === fish)
    ? fish
    : (view.fish[0]?.id ?? "");
  const action = (id: CampfireAction, label: string, disabled = false) => (
    <button
      type="button"
      id={id}
      disabled={disabled}
      onClick={() => onAction(id, selectedFish)}
    >
      {label}
    </button>
  );
  return (
    <div className="fire-card">
      <header>
        <div>
          <span className="inventory-eyebrow">TERRA / A LITTLE WARMTH</span>
          <h1>
            Tend the fire<span>.</span>
          </h1>
        </div>
        <button type="button" id="close-fire" onClick={onClose}>
          ESC ×
        </button>
      </header>
      <div className="fire-symbol">♨</div>
      <div className="fire-summary">
        <strong id="fire-state">
          {view.burning ? "FIRE BURNING" : "FIRE OUT"}
        </strong>
        <span id="fire-fuel">{view.fuel}</span>
      </div>
      <div className="fire-actions">
        {action("add-fuel", "Add wood · +30 game minutes")}
        {action(
          "toggle-fire",
          view.burning ? "Extinguish" : "Light fire",
          !view.canToggle,
        )}
      </div>
      <div className="fire-cooking">
        <span className="inventory-eyebrow">COOKING / ONE ITEM AT A TIME</span>
        <h3 id="cooking-state">{view.cooking}</h3>
        <progress
          id="cooking-progress"
          aria-label="Cooking progress"
          max="1"
          value={view.progress}
        />
        <div className="fire-actions">
          {action("cook-mushroom", "Cook mushroom", view.busy)}
          {action("boil-water", "Boil water flask", view.busy)}
        </div>
        <div className="fire-actions">
          {action("cook-meat", "Cook meat", view.busy)}
          {action("cook-small-meat", "Cook small meat", view.busy)}
        </div>
        <div className="fire-actions">
          {action("cancel-cooking", "Cancel & return input", !view.canCancel)}
          {action("collect-cooking", "Collect output", !view.canCollect)}
        </div>
        <div className="fire-actions">
          <label>
            Fish to cook
            <select
              id="fish-input"
              aria-label="Fish to cook"
              value={selectedFish}
              onChange={(event) => setFish(event.target.value)}
            >
              {view.fish.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          {action(
            "cook-fish",
            "Cook selected fish",
            view.busy || !selectedFish,
          )}
        </div>
      </div>
      <p id="fire-notice" role="status">
        {notice}
      </p>
      <footer>
        One wood burns for 30 game minutes. Cooking takes 4–8 game minutes. The
        world pauses while you are away.
      </footer>
    </div>
  );
}
export function mountCampfireWorkspace(
  container: HTMLElement,
  onClose: () => void,
  onAction: (action: CampfireAction, fish: string) => void,
) {
  const root = createRoot(container, "CampfireWorkspace");
  const store = new ViewStore<{ view: CampfireView | null; notice: string }>({
    view: null,
    notice:
      "Cooking pauses when the fire is out. Inputs and output remain here until collected.",
  });
  flushSync(() =>
    root.render(
      <CampfireWorkspace store={store} onClose={onClose} onAction={onAction} />,
    ),
  );
  return {
    render(view: CampfireView, notice: string) {
      flushSync(() => store.publish({ view, notice }));
    },
    dispose() {
      root.unmount();
    },
  };
}
