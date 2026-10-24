import { useSyncExternalStore } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { flushSync } from "react-dom";
import type { WorldMutationStore } from "../../../../persistence/WorldMutationStore";
import { ViewStore } from "../../bridge/ViewStore";
import { BoundElement } from "../../bridge/UIBindings";
function snapshot(store: WorldMutationStore) {
  const s = store.survival.stats;
  return {
    level: store.progression.level,
    stats: [
      {
        id: "health",
        name: "Health",
        icon: "♥",
        value: s.health,
        max: s.config.maxHealth,
      },
      {
        id: "stamina",
        name: "Stamina",
        icon: "ϟ",
        value: s.stamina,
        max: s.config.maxStamina,
      },
      { id: "hunger", name: "Hunger", icon: "◒", value: s.hunger, max: 100 },
      { id: "thirst", name: "Thirst", icon: "◕", value: s.thirst, max: 100 },
      {
        id: "temperature",
        name: "Body temperature",
        icon: "♨",
        value: s.bodyTemperature,
        max: 45,
      },
    ],
  };
}
function EquipmentView({
  store,
}: {
  store: ViewStore<ReturnType<typeof snapshot>>;
}) {
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return (
    <>
      <div className="inventory-section-heading">
        <h2>Character</h2>
        <span className="character-level">LEVEL {view.level}</span>
      </div>
      <div className="equipment-portrait">
        <svg
          className="character-diagram"
          viewBox="0 0 140 230"
          role="img"
          aria-label="Character equipment diagram"
        >
          <ellipse cx="70" cy="218" rx="43" ry="7" fill="#0005" />
          <path d="M28 65 15 80 17 139 34 140 40 83Z" fill="#344b34" />
          <path d="m42 125-5 78 23 2 13-65 4 65 23-2-5-78Z" fill="#4f5341" />
          <path d="M37 197h24v19H30v-11ZM78 197h23l9 9v10H78Z" fill="#574532" />
          <path d="m42 63-13 13 6 67 63 1 9-67-17-14Z" fill="#61704a" />
          <path
            d="m36 82-14 43 2 27 13 1 7-52M99 82l15 44-3 28-13-1-5-51"
            fill="#697651"
          />
          <path
            d="m23 143 14 2-1 16-12-2m74-14 13-1-1 16-11 1"
            fill="#bb9369"
          />
          <path d="m49 26 40-3 4 24-12 19H58L47 46Z" fill="#c7a177" />
          <path
            d="m43 31 3-15 33-7 18 14-3 17-11-15-27 5-4 22-8-9Z"
            fill="#483e2c"
          />
          <path
            d="m48 66 13 12-8 58-10-1M87 66l-9 13 11 57 9-1"
            stroke="#c0ac74"
            strokeWidth="5"
            fill="none"
          />
          <path d="M39 127h57v11H39Z" fill="#453c2e" />
          <rect x="64" y="127" width="10" height="10" fill="#b59e67" />
        </svg>
        <div className="equipment-slots">
          <div
            id="inventory-armor"
            className="inventory-grid"
            role="group"
            aria-label="Armor equipment slots"
          />
        </div>
      </div>
      <BoundElement as="p" id="armor-defense" className="equipment-defense" />
      <details className="attribute-details">
        <summary>Derived attributes</summary>
        <BoundElement as="p" id="character-attributes" className="item-facts" />
      </details>
      <section className="survival-card">
        <h3>Survival status</h3>
        {view.stats.map((s) => (
          <div
            key={s.id}
            className={
              "survival-stat" +
              ((
                s.id === "temperature"
                  ? s.value < 35 || s.value > 39
                  : s.value / s.max < 0.25
              )
                ? " critical"
                : "")
            }
            data-stat={s.id}
          >
            <span className="stat-icon" aria-hidden="true">
              {s.icon}
            </span>
            <div>
              <div>
                <span>{s.name}</span>
                <strong>
                  {s.id === "temperature"
                    ? s.value.toFixed(1) + " °C"
                    : Math.round(s.value) + " / " + Math.round(s.max)}
                </strong>
              </div>
              <progress max={s.max} value={s.value} aria-label={s.id} />
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
export class EquipmentPanel {
  readonly root = document.createElement("section");
  private view: ViewStore<ReturnType<typeof snapshot>>;
  private react: ReturnType<typeof createRoot>;
  constructor(private source: WorldMutationStore) {
    this.root.className = "character-column";
    this.root.setAttribute("aria-label", "Character equipment and survival");
    this.view = new ViewStore(snapshot(source));
    this.react = createRoot(this.root, "EquipmentView");
    flushSync(() => this.react.render(<EquipmentView store={this.view} />));
  }
  update(): void {
    const next = snapshot(this.source),
      previous = this.view.getSnapshot();
    if (
      next.level === previous.level &&
      next.stats.every(
        (s, i) =>
          s.value === previous.stats[i].value &&
          s.max === previous.stats[i].max,
      )
    )
      return;
    this.view.publish(next);
  }
  dispose(): void {
    this.react.unmount();
    this.root.remove();
  }
}
