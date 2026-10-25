import { useSyncExternalStore } from "react";
import { ViewStore } from "../../bridge/ViewStore";
import type { InputMode } from "../../../../core/InputMode";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { createPortal, flushSync } from "react-dom";

export interface TouchPreferences {
  mode: InputMode;
  sensitivity: number;
  deadZone: number;
}
export interface TouchActions {
  action: (name: string) => void;
  mode: (mode: InputMode) => void;
  preference: (name: "sensitivity" | "deadZone", value: number) => void;
}
export function TouchLayout({
  store,
  actions,
}: {
  store: ViewStore<TouchPreferences>;
  actions: TouchActions;
}) {
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return (
    <>
      <div className="touch-tools">
        <button
          type="button"
          onClick={() => actions.action("inventory")}
          data-action="inventory"
          aria-label="Open inventory"
        >
          ▣<small>Pack</small>
        </button>
        <button
          type="button"
          data-action="building"
          onClick={() => actions.action("building")}
        >
          ⌂<small>Build</small>
        </button>
        <button
          type="button"
          data-action="skills"
          onClick={() => actions.action("skills")}
        >
          ☆<small>Skills</small>
        </button>
        <button
          type="button"
          data-action="pause"
          onClick={() => actions.action("pause")}
        >
          Ⅱ<small>Menu</small>
        </button>
        <details className="touch-preferences">
          <summary aria-label="Touch settings">⚙</summary>
          <label>
            Look sensitivity
            <input
              type="range"
              min="0.3"
              max="3"
              step="0.1"
              value={view.sensitivity}
              onChange={(e) =>
                actions.preference("sensitivity", Number(e.target.value))
              }
              data-pref="sensitivity"
            />
          </label>
          <label>
            Joystick dead zone
            <input
              type="range"
              min="0.05"
              max="0.4"
              step="0.01"
              value={view.deadZone}
              onChange={(e) =>
                actions.preference("deadZone", Number(e.target.value))
              }
              data-pref="deadZone"
            />
          </label>
        </details>
      </div>
      <div
        className="touch-stick"
        role="group"
        aria-label="Movement joystick; push fully to sprint"
        data-control="move"
      >
        <span />
      </div>
      <div className="touch-actions">
        {[
          ["Mouse0", "Attack"],
          ["interact", "Interact"],
          ["Space", "Jump"],
          ["AltLeft", "Dodge"],
          ["KeyC", "Crouch / Dive"],
          ["Mouse2", "Block"],
        ].map(([code, label]) => (
          <button
            key={code}
            type="button"
            data-control={code}
            aria-label={label}
          >
            {label}
          </button>
        ))}
      </div>
      {createPortal(
        <label className="input-mode-choice">
          <span>Controls</span>
          <select
            aria-label="Input mode"
            value={view.mode}
            onChange={(e) => actions.mode(e.target.value as InputMode)}
          >
            <option value="auto">Automatic input</option>
            <option value="touch">Touch controls</option>
            <option value="hybrid">Keyboard + touch look</option>
            <option value="mouse">Mouse / keyboard</option>
          </select>
        </label>,
        document.body,
      )}
    </>
  );
}
export function mountTouchLayout(
  container: HTMLElement,
  initial: TouchPreferences,
  actions: TouchActions,
) {
  const root = createRoot(container, "TouchLayout");
  const store = new ViewStore(initial);
  flushSync(() => root.render(<TouchLayout store={store} actions={actions} />));
  return {
    update(preferences: TouchPreferences) {
      store.publish(preferences);
    },
    dispose() {
      root.unmount();
    },
  };
}
