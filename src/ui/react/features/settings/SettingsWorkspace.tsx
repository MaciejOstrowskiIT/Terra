import { uiPerformance } from "../../../../profiling/UIPerformance";
import "./settings-workspace.css";
import {
  memo,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { SettingsModel } from "./SettingsModel";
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
function matches(
  controller: Controller,
  path: string,
  terms: string[],
): boolean {
  const text =
    `${path} ${controller._name} ${controller.property}`.toLowerCase();
  return terms.every((term) => text.includes(term));
}
const Setting = memo(function Setting({
  controller: c,
  model,
}: {
  controller: Controller;
  model: SettingsModel;
}) {
  const cell = useMemo(() => model.control(c), [model, c]);
  const view = useSyncExternalStore(
    cell.subscribe,
    cell.getSnapshot,
    cell.getSnapshot,
  );
  const value = view.value;
  const refresh = () => model.sync();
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
        disabled={view.disabled}
        onClick={() => {
          if (typeof value === "function") value.call(c.object);
          internals(c)._callOnChange();
          refresh();
        }}
      >
        {view.name}
      </button>
    );
  else if (c instanceof OptionController)
    input = (
      <select
        aria-label={view.name}
        disabled={view.disabled}
        value={Math.max(
          0,
          view.values.findIndex((v: unknown) => v === value),
        )}
        onChange={(event) =>
          change(view.values[Number(event.target.value)] as unknown, true)
        }
      >
        {view.names.map((name: unknown, i: number) => (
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
        aria-label={view.name}
        disabled={view.disabled}
        value={view.color || "#000000"}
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
        aria-label={view.name}
        disabled={view.disabled}
        checked={value}
        onChange={(event) => change(event.target.checked, true)}
      />
    );
  else if (typeof value === "number") {
    const numeric = c instanceof NumberController ? c : undefined;
    input = (
      <input
        type="number"
        aria-label={view.name}
        disabled={view.disabled}
        value={Number.isFinite(value) ? value : ""}
        min={view.min}
        max={view.max}
        step={view.step ?? "any"}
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
        aria-label={view.name}
        disabled={view.disabled}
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
      className={`controller ${view.className.replace("controller", "")}`}
      hidden={view.hidden}
    >
      <div className="name">
        {c instanceof FunctionController ? "" : view.name}
      </div>
      <div className="widget">{input}</div>
    </div>
  );
});

const Folder = memo(function Folder({
  gui,
  path,
  terms,
  model,
  catalog,
  root = false,
}: {
  gui: GUI;
  path: string;
  terms: string[];
  model: SettingsModel;
  catalog: number;
  root?: boolean;
}) {
  const cell = model.folder(gui);
  const view = useSyncExternalStore(
    cell.subscribe,
    cell.getSnapshot,
    cell.getSnapshot,
  );
  const currentPath = path + " " + view.title;
  const controllers = view.controllers.filter(
    (c) => !terms.length || matches(c, currentPath, terms),
  );
  const visibleFolders = view.folders.filter(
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
  const open = root || terms.length > 0 || !view.closed;
  if (view.hidden) return null;
  return (
    <div
      className={"lil-gui" + (root ? " root" : "") + (open ? "" : " closed")}
    >
      {!root && (
        <button
          type="button"
          className="title"
          aria-expanded={open}
          onClick={() => {
            gui.open(gui._closed);
            model.sync();
          }}
        >
          {view.title}
        </button>
      )}
      {open && (
        <div className="children">
          {controllers.map((c) => (
            <Setting key={model.key(c)} controller={c} model={model} />
          ))}
          {visibleFolders.map((folder) => (
            <Folder
              key={model.key(folder)}
              gui={folder}
              path={currentPath}
              terms={terms}
              model={model}
              catalog={catalog}
            />
          ))}
        </div>
      )}
    </div>
  );
});
export { Folder as SettingsTree };

function SettingsWorkspace({
  gui,
  api,
  model,
}: {
  gui: GUI;
  api: { query: string; refresh?: () => void };
  model: SettingsModel;
}) {
  const [query, setQuery] = useState(api.query);
  const catalog = useSyncExternalStore(
    model.catalog.subscribe,
    model.catalog.getSnapshot,
    model.catalog.getSnapshot,
  );
  api.refresh = () => setQuery(api.query);
  useEffect(() => {
    let open = document.body.classList.contains("settings-open");
    const observer = new MutationObserver(() => {
      const next = document.body.classList.contains("settings-open");
      if (next && !open) model.sync();
      open = next;
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["class"],
    });
    const timer = window.setInterval(() => {
      if (!document.body.classList.contains("settings-open")) return;
      uiPerformance.measure("adapter.settings.scan", () => model.sync());
    }, 200);
    return () => {
      clearInterval(timer);
      observer.disconnect();
      api.refresh = undefined;
    };
  }, [model, api]);
  const terms = useMemo(
    () =>
      query.trim().length >= 2 ? query.toLowerCase().trim().split(/\s+/) : [],
    [query],
  );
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
      <Folder
        gui={gui}
        path=""
        terms={terms}
        model={model}
        catalog={terms.length ? catalog : 0}
        root
      />
    </>
  );
}
export function mountSettingsWorkspace(host: HTMLElement, gui: GUI) {
  const root = createRoot(host, "SettingsWorkspace"),
    model = new SettingsModel(gui),
    api = { query: "" } as { query: string; refresh?: () => void };
  host.dataset.reactSettings = "";
  flushSync(() =>
    root.render(<SettingsWorkspace gui={gui} api={api} model={model} />),
  );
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
      model.dispose();
    },
  };
}
