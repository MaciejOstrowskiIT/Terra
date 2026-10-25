import { useState, useSyncExternalStore } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { flushSync } from "react-dom";
import { ViewStore } from "../../bridge/ViewStore";

interface TestToolsView {
  options: { id: string; name: string }[];
  status: string;
  access: string;
  authHidden: boolean;
  disabled: boolean;
  busy: boolean;
  free: boolean;
}
const acknowledge = () => {};
function TestToolsWorkspace({ store }: { store: ViewStore<TestToolsView> }) {
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot),
    [selected, setSelected] = useState("wood");
  const item = view.options.some((o) => o.id === selected)
    ? selected
    : (view.options[0]?.id ?? "");
  return (
    <div className="test-tools-card">
      <header>
        <div>
          <small>TERRA / SETTINGS</small>
          <h2>Testing & sandbox</h2>
        </div>
        <button type="button" data-close="">
          Close · Esc
        </button>
      </header>
      <p data-access="">{view.access}</p>
      <form data-auth="" hidden={view.authHidden}>
        <label>
          Administrator key
          <input
            type="password"
            name="admin-key"
            autoComplete="off"
            maxLength={128}
            spellCheck={false}
          />
        </label>
        <button type="submit" disabled={view.busy}>
          Unlock for this session
        </button>
        <p>
          The key stays out of saves and browser storage. Access expires on
          disconnect.
        </p>
      </form>
      <fieldset data-controls="" disabled={view.disabled}>
        <legend>Items</legend>
        <label>
          Find an item
          <input
            type="search"
            data-search=""
            placeholder="wood, stone, tool…"
          />
        </label>
        <label>
          Item
          <select
            data-item=""
            aria-label="Item"
            value={item}
            onChange={(event) => setSelected(event.target.value)}
          >
            {view.options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.id})
              </option>
            ))}
          </select>
        </label>
        <label>
          Quantity
          <input
            data-quantity=""
            aria-label="Quantity"
            type="number"
            min={1}
            max={10000}
            defaultValue={100}
          />
        </label>
        <button type="button" data-give="">
          Give items
        </button>
        <button type="button" data-wood="">
          +100 Wood
        </button>
        <hr />
        <label className="free-building">
          <input
            type="checkbox"
            data-free=""
            checked={view.free}
            onChange={acknowledge}
          />{" "}
          Build without material costs
        </label>
        <p>
          Placement, collisions and support rules still apply. Free structures
          give no building XP or demolition refunds. This switch resets on world
          load / reconnect.
        </p>
      </fieldset>
      <p data-status="" role="status" aria-live="polite">
        {view.status}
      </p>
    </div>
  );
}
export function mountTestToolsWorkspace(host: HTMLElement) {
  const root = createRoot(host, "TestToolsWorkspace"),
    store = new ViewStore<TestToolsView>({
      options: [],
      status: "",
      access: "",
      authHidden: true,
      disabled: true,
      busy: false,
      free: false,
    });
  flushSync(() => root.render(<TestToolsWorkspace store={store} />));
  return {
    patch(patch: Partial<TestToolsView>) {
      flushSync(() => store.publish({ ...store.getSnapshot(), ...patch }));
    },
    dispose() {
      root.unmount();
    },
  };
}
