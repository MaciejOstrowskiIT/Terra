import { useSyncExternalStore } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { flushSync } from "react-dom";
import { itemIcon } from "../../../ItemIcons";
import { ViewStore } from "../../bridge/ViewStore";
import type { StationView, StationLiveView } from "./StationView";

const acknowledgeInput = () => {};
function Art({ icon }: { icon: string }) {
  return <span dangerouslySetInnerHTML={{ __html: itemIcon(icon) }} />;
}
function Materials({ values }: { values: StationView["materials"] }) {
  return (
    <div className="material-requirements">
      {values.map((v) => (
        <div
          key={v.id}
          className={`material-card ${v.have < v.need ? "missing" : "sufficient"}`}
        >
          <Art icon={v.icon} />
          <div>
            <small>{v.name}</small>
            <strong>
              {v.have.toLocaleString("en-US")} <em>/ {v.need}</em>
            </strong>
          </div>
        </div>
      ))}
    </div>
  );
}
function Status({
  store,
  part,
}: {
  store: ViewStore<StationLiveView>;
  part: "status" | "fuel" | "progress";
}) {
  const view = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  if (part === "status")
    return <span className="station-status status-pill">{view.status}</span>;
  if (part === "fuel") return <p className="station-fuel">{view.fuel}</p>;
  return (
    <progress
      className="station-progress"
      aria-label="Production progress"
      max="1"
      value={view.progress}
    />
  );
}
export function StationWorkspace({
  view: v,
  live,
}: {
  view: StationView;
  live: ViewStore<StationLiveView>;
}) {
  const detail = (
    <div className="workspace-item-detail">
      <span className="workspace-item-art">
        <Art icon={v.item.icon} />
      </span>
      <div>
        <h3>{v.item.name}</h3>
        <p>{v.item.description}</p>
        <span className="status-pill">{v.item.badge}</span>
      </div>
    </div>
  );
  return (
    <>
      <header className="station-summary">
        <div>
          <span className="inventory-eyebrow">
            TIER {v.tier} · LEVEL {v.level} / {v.maxLevel}
          </span>
          <h3>{v.name}</h3>
        </div>
        <Status store={live} part="status" />
      </header>
      <nav role="tablist" aria-label="Station tasks">
        {["craft", "repair", "upgrade"].map((tab) => (
          <button
            key={tab}
            type="button"
            data-station-action={tab}
            role="tab"
            aria-selected={v.tab === tab}
          >
            {tab === "craft"
              ? "Production"
              : tab === "repair"
                ? "Repair equipment"
                : "Improve equipment"}
          </button>
        ))}
      </nav>
      <ol className="station-workflow">
        {[
          v.tab === "craft" ? "Select recipe" : "Select equipment",
          "Review materials",
          v.tab === "craft" && v.hasFuel ? "Supply fuel" : "Preview result",
          v.tab === "craft" ? "Queue production" : "Confirm",
        ].map((text, i) => (
          <li key={i}>
            <b>{i + 1}</b>
            <span>{text}</span>
          </li>
        ))}
      </ol>
      {v.tab === "craft" ? (
        <div className="station-production">
          <div className="station-recipes">
            <label className="recipe-search">
              ⌕{" "}
              <input
                name="station-search"
                type="search"
                aria-label="Search station recipes"
                placeholder="Search recipes…"
                value={v.search}
                onChange={acknowledgeInput}
              />
            </label>
            <div className="recipe-list">
              {v.recipes.length ? (
                v.recipes.map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    className={`recipe-card${r.id === v.recipeId ? " selected" : ""}`}
                    data-station-action="select-recipe"
                    data-recipe={r.id}
                    aria-pressed={r.id === v.recipeId}
                  >
                    <Art icon={r.icon} />
                    <span>
                      <strong>{r.name}</strong>
                      <small>
                        {r.seconds}s · {r.requirement}
                      </small>
                    </span>
                  </button>
                ))
              ) : (
                <p className="empty-recipes">No matching production recipes.</p>
              )}
            </div>
          </div>
          <div className="station-operation">
            {detail}
            <h4>
              Required materials <small>In station / needed</small>
            </h4>
            <Materials values={v.materials} />
            <p className="craft-reason">{v.craftReason}</p>
            <div className="station-actions">
              <button
                type="button"
                data-station-action="supply"
                disabled={!v.canSupply}
              >
                Load missing ingredients
              </button>
              <label>
                Quantity{" "}
                <input
                  name="station-quantity"
                  aria-label="Station craft quantity"
                  type="number"
                  min="1"
                  max="10"
                  value={v.quantity}
                  onChange={acknowledgeInput}
                />
              </label>
              <button
                type="button"
                className="workspace-primary"
                data-station-action="enqueue"
                disabled={!v.canCraft}
              >
                Craft item × {v.quantity}
              </button>
            </div>
            <small>{v.duration}</small>
          </div>
        </div>
      ) : (
        <div className="station-equipment">
          <label>
            Selected equipment
            <select
              name="station-equipment"
              aria-label={`Equipment to ${v.tab}`}
              value={v.slot}
              onChange={acknowledgeInput}
            >
              {v.equipment.length ? (
                v.equipment.map((item) => (
                  <option key={item.slot} value={item.slot}>
                    {item.label}
                  </option>
                ))
              ) : (
                <option value={v.slot}>No equipment in your inventory</option>
              )}
            </select>
          </label>
          {detail}
          <div className="equipment-comparison">
            <div>
              <small>Current</small>
              <strong>{v.current}</strong>
              <span>{v.currentDurability}</span>
            </div>
            <b>›</b>
            <div>
              <small>After {v.tab === "repair" ? "repair" : "upgrade"}</small>
              <strong>{v.after}</strong>
              <span>{v.afterDescription}</span>
            </div>
          </div>
          <h4>
            Required materials <small>In pack / needed</small>
          </h4>
          <Materials values={v.materials} />
          <p className="craft-reason">{v.improvementReason}</p>
          <button
            type="button"
            className="workspace-primary"
            data-station-action={
              v.tab === "repair" ? "repair-item" : "upgrade-item"
            }
            disabled={!v.canImprove}
          >
            {v.tab === "repair" ? "Repair item" : "Improve equipment"}
          </button>
        </div>
      )}
      <section className="station-fuel-panel" hidden={!v.hasFuel}>
        <div>
          <h4>Production fuel</h4>
          <Status store={live} part="fuel" />
          <small>
            Accepted: {v.acceptedFuel}. Used for production, not repairs.
          </small>
        </div>
        <button
          type="button"
          data-station-action="fuel"
          disabled={!v.fuelInPack}
        >
          + Add fuel
        </button>
      </section>
      <div className="station-bottom">
        <section className="station-queue">
          <h4>
            Production queue <small>{v.jobs.length} / 8</small>
          </h4>
          <Status store={live} part="progress" />
          {v.jobs.length ? (
            v.jobs.map((j) => (
              <div key={j.id} className="station-job">
                <Art icon={j.icon} />
                <div>
                  <strong>
                    {j.name} × {j.quantity}
                  </strong>
                  <small>{j.status}</small>
                </div>
                <button
                  type="button"
                  data-station-action="cancel"
                  data-job={j.id}
                  aria-label={`Cancel station job ${j.id}`}
                >
                  ×
                </button>
              </div>
            ))
          ) : (
            <p className="empty-queue">
              No work queued. Collect finished items from the output slots.
            </p>
          )}
        </section>
        <details className="station-upgrade">
          <summary>Technology & station upgrade</summary>
          <p>
            {v.technologies.map((t) => (
              <span key={t.id}>
                {t.label}
                <br />
              </span>
            ))}
          </p>
          <Materials values={v.upgradeMaterials} />
          <button
            type="button"
            data-station-action="station-upgrade"
            disabled={!v.canUpgrade}
          >
            {v.level >= v.maxLevel
              ? "Maximum station level"
              : `Upgrade station to level ${v.level + 1}`}
          </button>
        </details>
      </div>
    </>
  );
}
export function mountStationWorkspace(container: HTMLElement) {
  const root = createRoot(container, "StationWorkspace");
  const live = new ViewStore<StationLiveView>({
    status: "",
    fuel: "",
    progress: 0,
  });
  return {
    render(view: StationView) {
      flushSync(() =>
        root.render(<StationWorkspace key={view.id} view={view} live={live} />),
      );
    },
    updateLive(view: StationLiveView) {
      const previous = live.getSnapshot();
      if (
        view.status !== previous.status ||
        view.fuel !== previous.fuel ||
        view.progress !== previous.progress
      )
        live.publish(view);
    },
    dispose() {
      root.unmount();
    },
  };
}
