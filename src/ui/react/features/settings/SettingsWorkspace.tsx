import { uiPerformance } from "../../../../profiling/UIPerformance";
import { useEffect, useState } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { flushSync } from "react-dom";
import GUI, {
  Controller,
  ColorController,
  OptionController,
  NumberController,
  FunctionController,
} from "lil-gui";

interface Callbacks {
  _callOnChange(): void;
  _callOnFinishChange(): void;
  _setValueFromHexString?(value: string): void;
  _snapClampSetValue?(value: number): void;
}
const internals = (controller: Controller) =>
  controller as unknown as Callbacks;
function valueOf(controller: Controller): unknown {
  return controller.getValue() as unknown;
}
function matches(
  controller: Controller,
  path: string,
  terms: string[],
): boolean {
  const text =
    `${path} ${controller._name} ${controller.property}`.toLowerCase();
  return terms.every((term) => text.includes(term));
}
function Setting({
  controller: c,
  refresh,
}: {
  controller: Controller;
  refresh: () => void;
}) {
  const value = valueOf(c);
  const finish = () => {
    internals(c)._callOnFinishChange();
    refresh();
  };
  const change = (next: unknown, complete = false) => {
    c.setValue(next);
    if (complete) finish();
    else refresh();
  };
  let input;
  if (c instanceof FunctionController || typeof value === "function")
    input = (
      <button
        type="button"
        disabled={c._disabled}
        onClick={() => {
          if (typeof value === "function") value.call(c.object);
          internals(c)._callOnChange();
          refresh();
        }}
      >
        {c._name}
      </button>
    );
  else if (c instanceof OptionController)
    input = (
      <select
        aria-label={c._name}
        disabled={c._disabled}
        value={Math.max(
          0,
          c._values.findIndex((v: unknown) => v === value),
        )}
        onChange={(event) =>
          change(c._values[Number(event.target.value)] as unknown, true)
        }
      >
        {c._names.map((name: unknown, i: number) => (
          <option key={i} value={i}>
            {String(name)}
          </option>
        ))}
      </select>
    );
  else if (c instanceof ColorController)
    input = (
      <input
        type="color"
        aria-label={c._name}
        disabled={c._disabled}
        value={c.$input.value || "#000000"}
        onChange={(event) => {
          internals(c)._setValueFromHexString?.(event.target.value);
          finish();
        }}
      />
    );
  else if (typeof value === "boolean")
    input = (
      <input
        type="checkbox"
        aria-label={c._name}
        disabled={c._disabled}
        checked={value}
        onChange={(event) => change(event.target.checked, true)}
      />
    );
  else if (typeof value === "number") {
    const numeric = c instanceof NumberController ? c : undefined;
    input = (
      <input
        type="number"
        aria-label={c._name}
        disabled={c._disabled}
        value={Number.isFinite(value) ? value : ""}
        min={numeric?._min as number | undefined}
        max={numeric?._max as number | undefined}
        step={(numeric?._step as number | undefined) ?? "any"}
        onChange={(event) => {
          const number = event.target.valueAsNumber;
          if (Number.isFinite(number)) {
            if (numeric) {
              internals(c)._snapClampSetValue?.(number);
              refresh();
            } else change(number);
          }
        }}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.key === "Enter") finish();
        }}
      />
    );
  } else
    input = (
      <input
        type="text"
        aria-label={c._name}
        disabled={c._disabled}
        value={String(value ?? "")}
        onChange={(event) => change(event.target.value)}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.key === "Enter") finish();
        }}
      />
    );
  return (
    <div
      className={`controller ${c.domElement.className.replace("controller", "")}`}
      hidden={c._hidden}
    >
      <div className="name">
        {c instanceof FunctionController ? "" : c._name}
      </div>
      <div className="widget">{input}</div>
    </div>
  );
}
function Folder({
  gui,
  path,
  terms,
  refresh,
  root = false,
}: {
  gui: GUI;
  path: string;
  terms: string[];
  refresh: () => void;
  root?: boolean;
}) {
  const currentPath = `${path} ${gui._title}`;
  const controllers = gui.controllers.filter(
    (c) => !terms.length || matches(c, currentPath, terms),
  );
  const visibleFolders = gui.folders.filter(
    (folder) =>
      !terms.length ||
      folder.controllersRecursive().some((c) => {
        const ancestors: string[] = [];
        let parent: GUI | undefined = c.parent;
        while (parent) {
          ancestors.push(parent._title);
          parent = parent.parent;
        }
        return matches(c, ancestors.join(" "), terms);
      }),
  );
  const open = root || terms.length > 0 || !gui._closed;
  return (
    <div
      className={`lil-gui${root ? " root" : ""}${open ? "" : " closed"}`}
      hidden={gui._hidden}
    >
      {!root && (
        <button
          type="button"
          className="title"
          aria-expanded={open}
          onClick={() => {
            gui.open(gui._closed);
            refresh();
          }}
        >
          {gui._title}
        </button>
      )}
      <div className="children" hidden={!open}>
        {controllers.map((c) => (
          <Setting
            key={c.property + c._name}
            controller={c}
            refresh={refresh}
          />
        ))}
        {visibleFolders.map((folder, i) => (
          <Folder
            key={folder._title + i}
            gui={folder}
            path={currentPath}
            terms={terms}
            refresh={refresh}
          />
        ))}
      </div>
    </div>
  );
}
function SettingsWorkspace({
  gui,
  api,
}: {
  gui: GUI;
  api: { query: string; refresh?: () => void };
}) {
  const [query, setQuery] = useState(api.query),
    [, revision] = useState(0);
  const refresh = () => revision((n) => n + 1);
  api.refresh = () => {
    setQuery(api.query);
    refresh();
  };
  useEffect(() => {
    const seen = new WeakSet<Controller>();
    let previous = "";
    const timer = window.setInterval(
      () =>
        uiPerformance.measure("adapter.settings.scan", () => {
          if (!document.body.classList.contains("settings-open")) return;
          const controllers = gui.controllersRecursive();
          // The compatibility model is never displayed; stop its per-controller RAF listeners.
          for (const controller of controllers)
            if (!seen.has(controller)) {
              seen.add(controller);
              controller.listen(false);
            }
          const signature = JSON.stringify([
            gui.foldersRecursive().map((f) => [f._title, f._closed, f._hidden]),
            controllers.map((c) => [
              c._name,
              c._disabled,
              c._hidden,
              c instanceof ColorController
                ? (c.updateDisplay(), c.$input.value)
                : valueOf(c),
            ]),
          ]);
          if (signature !== previous) {
            previous = signature;
            refresh();
          }
        }),
      200,
    );
    return () => {
      clearInterval(timer);
      api.refresh = undefined;
    };
  }, [gui, api]);
  const terms =
    query.trim().length >= 2 ? query.toLowerCase().trim().split(/\s+/) : [];
  const count = terms.length
    ? gui.controllersRecursive().filter((c) => {
        const path: string[] = [];
        let parent: GUI | undefined = c.parent;
        while (parent) {
          path.push(parent._title);
          parent = parent.parent;
        }
        return matches(c, path.join(" "), terms);
      }).length
    : 0;
  return (
    <>
      <div className="gui-search-box">
        <div className="gui-search-field">
          <input
            className="gui-search-input"
            aria-label="Search settings"
            placeholder="Search parameters..."
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              api.query = event.target.value;
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Escape") {
                event.preventDefault();
                if (query) {
                  setQuery("");
                  api.query = "";
                } else document.getElementById("close-settings")?.click();
              }
            }}
          />
          <button
            type="button"
            className="gui-search-clear"
            aria-label="Clear search"
            hidden={!query}
            onClick={() => {
              setQuery("");
              api.query = "";
            }}
          >
            ×
          </button>
        </div>
        <span className="gui-search-count" aria-live="polite">
          {terms.length
            ? `${count} ${count === 1 ? "setting" : "settings"} found`
            : query.trim().length === 1
              ? "Type 2+ characters to search"
              : ""}
        </span>
      </div>
      {terms.length > 0 && count === 0 && (
        <p className="gui-search-empty">
          No settings found matching "{query.trim()}"
        </p>
      )}
      <Folder gui={gui} path="" terms={terms} refresh={refresh} root />
    </>
  );
}
export function mountSettingsWorkspace(host: HTMLElement, gui: GUI) {
  const root = createRoot(host, "SettingsWorkspace"),
    api = { query: "" } as { query: string; refresh?: () => void };
  host.dataset.reactSettings = "";
  flushSync(() => root.render(<SettingsWorkspace gui={gui} api={api} />));
  return {
    search(query: string) {
      api.query = query;
      api.refresh?.();
    },
    focus() {
      const input = host.querySelector<HTMLInputElement>(
        '[aria-label="Search settings"]',
      );
      input?.focus();
      input?.select();
    },
    blur() {
      host
        .querySelector<HTMLInputElement>('[aria-label="Search settings"]')
        ?.blur();
    },
    dispose() {
      root.unmount();
    },
  };
}
