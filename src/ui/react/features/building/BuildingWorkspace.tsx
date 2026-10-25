import { BuildingWheel } from "./BuildingWheel";
import { useSyncExternalStore } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { createPortal, flushSync } from "react-dom";
import { BoundElement } from "../../bridge/UIBindings";
import { ViewStore } from "../../bridge/ViewStore";

export interface Piece {
  id: string;
  name: string;
  category: string;
  label: string;
  art: string;
  cost?: string;
  description?: string;
}
interface Actions {
  select: (index: number) => void;
  menu: (open: boolean, escape?: boolean) => void;
  category: (category: string) => void;
  demo: () => void;
  exit: () => void;
  confirm: () => void;
  cancel: () => void;
  rotate: () => void;
  height: (direction: number) => void;
}
function BuildingWorkspace({
  store,
  pieces,
  actions,
  confirmation,
  wheel,
}: {
  store: ViewStore<{ selected: number; category: string; menu: boolean }>;
  pieces: Piece[];
  actions: Actions;
  confirmation: HTMLElement;
  wheel: HTMLElement;
}) {
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return (
    <>
      <div
        className="build-heading"
        onContextMenu={(event) => {
          event.preventDefault();
          actions.exit();
        }}
      >
        <div className="build-brand">
          <span className="build-eyebrow">TERRA / HOMESTEAD</span>
          <strong>Build</strong>
          <button type="button" onClick={() => actions.menu(true)}>
            Choose piece <kbd>B</kbd>
          </button>
        </div>
        <BoundElement
          as="button"
          type="button"
          id="build-rotate"
          aria-label="Rotate structure (R)"
          onClick={actions.rotate}
        >
          Rotate <kbd>R</kbd> ·{" "}
          <BoundElement as="span" id="build-rotation">
            0°
          </BoundElement>
        </BoundElement>
        <BoundElement
          as="button"
          type="button"
          id="build-demolition"
          onClick={actions.demo}
        >
          Demolish <kbd>V</kbd>
        </BoundElement>
        <button
          type="button"
          id="build-exit"
          aria-label="Exit building mode"
          onClick={actions.exit}
        >
          ×
        </button>
      </div>
      <div className="build-piece-title">
        <BoundElement as="h2" id="build-piece-name" />
        <BoundElement as="span" id="build-piece-detail" />
        <BoundElement as="div" id="build-height">
          <BoundElement
            as="button"
            type="button"
            id="build-lower"
            aria-label="Lower foundation 10 cm"
            title="Minus (−) / PageDown / Shift + wheel down"
            onClick={() => actions.height(-1)}
          >
            −
          </BoundElement>
          <BoundElement as="span" id="build-height-value" />
          <BoundElement
            as="button"
            type="button"
            id="build-raise"
            aria-label="Raise foundation 10 cm"
            title="Equals (=) / PageUp / Shift + wheel up"
            onClick={() => actions.height(1)}
          >
            +
          </BoundElement>
        </BoundElement>
      </div>
      <BoundElement
        as="p"
        id="build-stair-direction"
        className="build-direction"
        hidden
      />
      <div className="build-placement">
        <BoundElement as="strong" id="build-status" />
        <BoundElement as="span" id="build-cost" />
      </div>
      <div className="build-hint">
        <span>
          <b>LMB</b> place · <b>R</b> rotate · <b>Wheel</b> select
        </span>
        <BoundElement as="span" id="build-height-hint" />
        <span>
          <b>B</b> choose · <b>RMB / ESC</b> exit
        </span>
      </div>
      {view.menu &&
        createPortal(
          <BuildingWheel
            pieces={pieces}
            selected={view.selected}
            category={view.category}
            onCategory={actions.category}
            onSelect={actions.select}
            onClose={(escape) => actions.menu(false, escape)}
            onExit={actions.exit}
          />,
          wheel,
        )}
      {createPortal(
        <div>
          <span className="build-eyebrow">DELIBERATE DEMOLITION</span>
          <h2>Take this structure down?</h2>
          <BoundElement as="p" id="build-confirm-description" />
          <BoundElement as="p" id="build-confirm-refund" />
          <BoundElement as="p" id="build-confirm-error" />
          <div>
            <button
              type="button"
              id="build-confirm-cancel"
              onClick={actions.cancel}
            >
              Keep structure
            </button>
            <BoundElement
              as="button"
              type="button"
              id="build-confirm-remove"
              onClick={actions.confirm}
            >
              Demolish & refund
            </BoundElement>
          </div>
        </div>,
        confirmation,
      )}
    </>
  );
}
export function mountBuildingWorkspace(
  host: HTMLElement,
  confirmation: HTMLElement,
  wheel: HTMLElement,
  pieces: Piece[],
  actions: Actions,
) {
  const root = createRoot(host, "BuildingWorkspace"),
    store = new ViewStore({ selected: -1, category: "All", menu: false });
  flushSync(() =>
    root.render(
      <BuildingWorkspace
        store={store}
        pieces={pieces}
        actions={actions}
        confirmation={confirmation}
        wheel={wheel}
      />,
    ),
  );
  return {
    select(selected: number, category: string) {
      const current = store.getSnapshot();
      if (selected !== current.selected || category !== current.category)
        store.publish({ ...current, selected, category });
    },
    menu(menu: boolean) {
      const current = store.getSnapshot();
      if (current.menu !== menu)
        flushSync(() => store.publish({ ...current, menu }));
    },
    dispose() {
      root.unmount();
    },
  };
}
