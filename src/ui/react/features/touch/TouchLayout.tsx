import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { createPortal, flushSync } from "react-dom";

export function mountTouchLayout(container: HTMLElement) {
  const preference = document.createElement("label");
  preference.className = "input-mode-choice";
  document.body.append(preference);
  const root = createRoot(container, "TouchLayout");
  flushSync(() =>
    root.render(
      <>
        <div className="touch-tools">
          <button
            type="button"
            data-action="inventory"
            aria-label="Open inventory"
          >
            ▣<small>Pack</small>
          </button>
          <button type="button" data-action="building">
            ⌂<small>Build</small>
          </button>
          <button type="button" data-action="skills">
            ☆<small>Skills</small>
          </button>
          <button type="button" data-action="pause">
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
                defaultValue="1"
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
                defaultValue="0.14"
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
          <select aria-label="Input mode" defaultValue="auto">
            <option value="auto">Automatic input</option>
            <option value="touch">Touch controls</option>
            <option value="mouse">Mouse / keyboard</option>
          </select>,
          preference,
        )}
      </>,
    ),
  );
  return {
    mode: preference.querySelector("select")!,
    preference,
    dispose() {
      root.unmount();
      preference.remove();
    },
  };
}
