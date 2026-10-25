import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { itemIcon } from "../../../ItemIcons";
import { CraftingViewStore } from "./CraftingViewStore";

function Art({ icon }: { icon: string }) {
  // Existing trusted SVG artwork only; recipe/mod names use React text nodes.
  return <span dangerouslySetInnerHTML={{ __html: itemIcon(icon) }} />;
}

function CraftingQueue({ store }: { store: CraftingViewStore }) {
  const jobs = useSyncExternalStore(
    store.subscribeQueue,
    store.getQueueSnapshot,
  );
  return (
    <>
      <div className="inventory-section-heading queue-heading">
        <h2>
          Crafting queue <span id="queue-count">{jobs.length} / 8</span>
        </h2>
      </div>
      <div id="craft-queue" className="craft-queue">
        {jobs.length ? (
          jobs.map((job) => (
            <div key={job.id} className="queue-job" data-job={job.id}>
              <Art icon={job.icon} />
              <div>
                <strong>
                  {job.name} × {job.quantity}
                </strong>
                <small className="queue-time">{job.time}</small>
                <div className="queue-track">
                  <i style={{ transform: `scaleX(${job.fraction})` }} />
                </div>
              </div>
              <button
                type="button"
                data-cancel-job={job.id}
                aria-label={`Cancel ${job.name} craft`}
              >
                ×
              </button>
            </div>
          ))
        ) : (
          <p className="empty-queue">
            Nothing in the queue.
            <br />
            Make something worth carrying.
          </p>
        )}
      </div>
    </>
  );
}

function CraftingWorkspace({ store }: { store: CraftingViewStore }) {
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const quantity =
    Number.isSafeInteger(view.quantity) && view.quantity > 0
      ? view.quantity
      : 1;
  const detail = view.detail;
  return (
    <>
      <div className="inventory-section-heading">
        <h2>
          Crafting <span>BY HAND</span>
        </h2>
        <span>Make the next step.</span>
      </div>
      <label className="recipe-search">
        <span>⌕</span>
        <input
          id="recipe-search"
          type="search"
          placeholder="Find a recipe…"
          aria-label="Search recipes"
        />
      </label>
      <div
        className="craft-categories"
        role="tablist"
        aria-label="Crafting categories"
      >
        {[
          ["all", "All"],
          ["tools", "Tools"],
          ["armor", "Armor"],
          ["camp", "Camp"],
          ["materials", "Materials"],
        ].map(([id, name]) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-category={id}
            aria-selected={view.category === id}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="craft-browser">
        <div id="recipe-list" className="recipe-list">
          {view.recipes.length ? (
            view.recipes.map((r) => (
              <button
                type="button"
                key={r.id}
                data-recipe={r.id}
                className={`recipe-card${r.id === view.recipe ? " selected" : ""}`}
                aria-pressed={r.id === view.recipe}
              >
                <Art icon={r.icon} />
                <span>
                  <strong>{r.name}</strong>
                  <small>
                    {r.seconds}s · {r.category}
                  </small>
                </span>
                <span className="recipe-arrow">›</span>
              </button>
            ))
          ) : (
            <p className="empty-recipes">No matching recipes.</p>
          )}
        </div>
        <div className="craft-selection">
          <div id="recipe-information" className="recipe-information">
            {detail ? (
              <>
                <div className="recipe-title">
                  <Art icon={detail.icon} />
                  <div>
                    <span className="inventory-eyebrow">
                      {detail.seconds} SECONDS / HAND CRAFTING
                    </span>
                    <h3>{detail.name}</h3>
                  </div>
                </div>
                <p>{detail.description}</p>
                <div className="ingredient-heading">
                  <span>Ingredients</span>
                  <span>Available / needed</span>
                </div>
                <div className="material-requirements">
                  {detail.ingredients.map((i) => (
                    <div
                      key={i.id}
                      className={`material-card ${i.have < i.need ? "missing" : "sufficient"}`}
                    >
                      <Art icon={i.icon} />
                      <div>
                        <small>{i.name}</small>
                        <strong>
                          {i.have.toLocaleString("en-US")} <em>/ {i.need}</em>
                        </strong>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="empty-recipes">
                Choose another category or search to find a hand-crafting
                recipe.
              </p>
            )}
          </div>
          <div className="craft-order">
            <label className="quantity-stepper">
              <button
                type="button"
                data-quantity-step="-1"
                aria-label="Decrease craft quantity"
              >
                −
              </button>
              Quantity{" "}
              <input
                id="craft-quantity"
                type="number"
                min="1"
                max="10"
                defaultValue={view.quantity}
                aria-label="Craft quantity"
              />
              <button
                type="button"
                data-quantity-step="1"
                aria-label="Increase craft quantity"
              >
                +
              </button>
            </label>
            <button type="button" id="craft-button" disabled={!view.canCraft}>
              Craft {quantity} {quantity === 1 ? "item" : "items"}{" "}
              <span>↗</span>
            </button>
            <p
              id="craft-reason"
              className={`craft-reason${view.canCraft ? "" : " unavailable"}`}
            >
              {view.reason}
            </p>
          </div>
        </div>
      </div>
      <CraftingQueue store={store} />
    </>
  );
}

export function mountCraftingWorkspace(
  container: HTMLElement,
  store: CraftingViewStore,
): () => void {
  const root = createRoot(container, "CraftingWorkspace");
  container.dataset.reactCrafting = "";
  flushSync(() => root.render(<CraftingWorkspace store={store} />));
  return () => root.unmount();
}
