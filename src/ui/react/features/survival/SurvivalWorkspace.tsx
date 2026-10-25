import { useEffect, useRef, useSyncExternalStore } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { createPortal, flushSync } from "react-dom";
import type { WorldMutationStore } from "../../../../persistence/WorldMutationStore";
import { EFFECTS, EFFECT_DETAILS } from "../../../../survival/StatusEffects";
import { survivalWarning } from "../../../../survival/SurvivalWarnings";
import { ViewStore } from "../../bridge/ViewStore";
import { BoundElement } from "../../bridge/UIBindings";

export function createSurvivalView(store: WorldMutationStore) {
  const v = store.survival,
    s = v.stats;
  return {
    hunger: Math.round(s.hunger),
    thirst: Math.round(s.thirst),
    temperature: s.bodyTemperature.toFixed(1),
    clock: `DAY ${Math.floor((v.state.elapsed + 9 * 3600) / 86400) + 1} · ${String(Math.floor(v.hour)).padStart(2, "0")}:${String(Math.floor((v.hour % 1) * 60)).padStart(2, "0")}`,
    warning: survivalWarning(
      s.bodyTemperature,
      v.effects.active,
      v.needsEnabled,
      v.dead,
    ),
    effects: v.effects.active.map((e) => ({
      id: e.id,
      harmful: !!EFFECTS[e.id].damage,
      description: EFFECT_DETAILS[e.id].description,
      text: `${EFFECT_DETAILS[e.id].icon} ${EFFECTS[e.id].label}${e.id === "food-poisoning" ? ` · ${Math.ceil(e.remaining)}s` : ""}`,
    })),
    useRemaining: v.useRemaining,
    condition: [
      `${Math.round(s.health)} health`,
      `${Math.round(s.stamina)} stamina`,
      `${Math.round(s.hunger)} hunger`,
      `${Math.round(s.thirst)} thirst`,
      `${s.bodyTemperature.toFixed(1)} °C body`,
      `${Math.round(s.wetness)}% wet`,
    ],
    environment: `${v.useRemaining > 0 ? `Using supplies… ${Math.round((1 - v.useRemaining / 0.85) * 100)}% · ` : ""}Air ${v.ambient.toFixed(1)} °C · ${v.sheltered ? "Enclosed shelter" : "Exposed"} · Fire warmth +${v.heat.toFixed(1)} °C`,
    dead: v.dead,
    deathReason: `${v.state.deathReason}. Your journey is not over.`,
    deathCoordinates: v.state.deathPosition
      ? `LAST SEEN  /  ${v.state.deathPosition.map((n) => n.toFixed(0)).join(" · ")}`
      : "",
    loot: v.state.corpseId
      ? "Your belongings are waiting in a pack where you fell. Return and press E to recover them."
      : "Your pack was empty. A fresh start awaits.",
    destination: v.respawnPosition()
      ? "Respawn at your bound sleeping bag"
      : "Respawn at a safe starting point",
  };
}
type SurvivalView = ReturnType<typeof createSurvivalView>;
function Warning({ view, id }: { view: SurvivalView; id: string }) {
  return (
    <div
      id={id}
      className="survival-warning"
      hidden={!view.warning}
      data-severity={view.warning?.severity ?? ""}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <strong>{view.warning?.title}</strong>
      <span>{view.warning?.detail}</span>
      <small>{view.warning?.hint}</small>
    </div>
  );
}
function Effects({ view }: { view: SurvivalView }) {
  return (
    <>
      {view.effects.map((e) => (
        <span
          key={e.id}
          className={`effect${e.harmful ? " harmful" : ""}`}
          title={e.description}
        >
          {e.text}
        </span>
      ))}
    </>
  );
}
function SurvivalWorkspace({
  store,
  targets,
  onRespawn,
}: {
  store: ViewStore<SurvivalView>;
  targets: {
    vitals: HTMLElement;
    warning: HTMLElement;
    overlay: HTMLElement;
    detail: HTMLElement;
  };
  onRespawn: () => void;
}) {
  const view = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const respawn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (view.dead) respawn.current?.focus({ preventScroll: true });
  }, [view.dead]);
  return (
    <>
      {createPortal(
        <>
          <div className="needs-clock">
            <span id="world-clock">{view.clock}</span>
            <span id="body-temperature">Body {view.temperature} °C</span>
          </div>
          {(["hunger", "thirst"] as const).map((id) => (
            <div key={id} className={`vital ${id}`}>
              <div className="vital-label">
                <span>{id.toUpperCase()}</span>
                <strong id={`${id}-value`}>{view[id]} / 100</strong>
              </div>
              <div
                className={`vital-track${view[id] < 15 ? " critical" : ""}`}
                role="progressbar"
                aria-label={id.toUpperCase()}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={view[id]}
              >
                <div
                  id={`${id}-bar`}
                  style={{ transform: `scaleX(${view[id] / 100})` }}
                />
              </div>
            </div>
          ))}
          <BoundElement as="div" id="weather-status" aria-label="Weather" />
          <div id="status-effects" aria-label="Active status effects">
            <Effects view={view} />
          </div>
          <div id="use-progress" hidden={view.useRemaining <= 0}>
            Using supplies…{" "}
            <progress max={0.85} value={0.85 - view.useRemaining} />
          </div>
        </>,
        targets.vitals,
      )}
      {createPortal(
        <Warning view={view} id="survival-damage-warning" />,
        targets.warning,
      )}
      {createPortal(
        <Warning view={view} id="survival-overlay-warning" />,
        targets.overlay,
      )}
      {createPortal(
        <>
          <span className="inventory-eyebrow">YOUR CONDITION</span>
          <div>
            {view.condition.map((text, i) => (
              <b key={i}>{text}</b>
            ))}
          </div>
          <p>{view.environment}</p>
          <div>
            {view.effects.length ? (
              <Effects view={view} />
            ) : (
              <span>No active effects · Keep food and water close.</span>
            )}
          </div>
        </>,
        targets.detail,
      )}
      <section
        id="death-screen"
        hidden={!view.dead}
        role="dialog"
        aria-modal="true"
        aria-label="You have died"
      >
        <div className="death-card">
          <span className="inventory-eyebrow">TERRA / ANOTHER CHANCE</span>
          <div className="death-mark">✳</div>
          <h1>
            The wild carries on<span>.</span>
          </h1>
          <p id="death-reason">{view.deathReason}</p>
          <div className="death-coordinates">{view.deathCoordinates}</div>
          <p className="death-loot">{view.loot}</p>
          <button
            type="button"
            ref={respawn}
            className="survival-primary"
            id="respawn-player"
            onClick={onRespawn}
          >
            Begin again <span>↗</span>
          </button>
          <small id="respawn-destination">{view.destination}</small>
        </div>
      </section>
    </>
  );
}
export function mountSurvivalWorkspace(
  initial: SurvivalView,
  onRespawn: () => void,
) {
  const host = document.createElement("div");
  host.style.display = "contents";
  document.body.append(host);
  const vitals = document.createElement("div");
  vitals.className = "needs-vitals";
  document.querySelector(".survival-hud .survival-controls")!.before(vitals);
  const warning = document.createElement("div");
  warning.style.display = "contents";
  const health = document.getElementById("health-bar")!;
  health.closest(".vital")!.after(warning);
  health.parentElement!.setAttribute(
    "aria-describedby",
    "survival-damage-warning",
  );
  const overlay = document.createElement("div");
  overlay.style.display = "contents";
  document.body.append(overlay);
  const detail = document.createElement("div");
  detail.className = "survival-detail";
  document.querySelector("#inventory-screen .pack-column")!.append(detail);
  const root = createRoot(host, "SurvivalWorkspace"),
    store = new ViewStore(initial);
  flushSync(() =>
    root.render(
      <SurvivalWorkspace
        store={store}
        targets={{ vitals, warning, overlay, detail }}
        onRespawn={onRespawn}
      />,
    ),
  );
  return {
    render(view: SurvivalView) {
      const header = document.querySelector(
        "body.inventory-open #inventory-screen .inventory-header,body.container-open #container-screen .inventory-header,body.campfire-open #campfire-screen .fire-card > header",
      );
      if (header && header.nextElementSibling !== overlay)
        header.after(overlay);
      overlay.style.display = header ? "contents" : "none";
      health.classList.toggle(
        "environment-damage",
        view.warning?.severity === "damage",
      );
      document.body.classList.toggle("player-dead", view.dead);
      store.publish(view);
    },
    dispose() {
      root.unmount();
      for (const node of [host, vitals, warning, overlay, detail])
        node.remove();
    },
  };
}
