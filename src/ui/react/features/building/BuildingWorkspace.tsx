import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { createPortal, flushSync } from "react-dom";
import { BoundElement } from "../../bridge/UIBindings";
import { ViewStore } from "../../bridge/ViewStore";

interface Piece {
  id: string;
  name: string;
  category: string;
  label: string;
  art: string;
}
interface Actions {
  select: (index: number) => void;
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
}: {
  store: ViewStore<{ selected: number; category: string }>;
  pieces: Piece[];
  actions: Actions;
  confirmation: HTMLElement;
}) {
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot),
    palette = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    palette.current
      ?.querySelector<HTMLElement>(".selected")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [view.selected]);
  return (
    <>
      <div className="build-heading">
        <span className="build-eyebrow">TERRA / HOMESTEAD</span>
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
            title="PageDown / Shift + wheel down"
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
            title="PageUp / Shift + wheel up"
            onClick={() => actions.height(1)}
          >
            +
          </BoundElement>
        </BoundElement>
      </div>
      <nav className="build-categories" aria-label="Building categories">
        {[
          "All",
          "Floors",
          "Vertical Access",
          "Doors & Hatches",
          "Structures",
        ].map((name) => (
          <button
            type="button"
            key={name}
            data-build-category={name}
            aria-pressed={view.category === name}
            onClick={() => actions.category(name)}
          >
            {name}
          </button>
        ))}
      </nav>
      <div id="build-palette" ref={palette} aria-label="Building pieces">
        {pieces.map((p, index) => (
          <button
            type="button"
            key={p.id}
            aria-label={`Build ${p.name}`}
            title={p.name}
            data-piece={p.id}
            data-category={p.category}
            className={view.selected === index ? "selected" : ""}
            hidden={view.category !== "All" && p.category !== view.category}
            onClick={() => actions.select(index)}
          >
            <span dangerouslySetInnerHTML={{ __html: p.art }} />
            <span>{p.label}</span>
          </button>
        ))}
      </div>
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
          <b>RMB / ESC / B</b> cancel
        </span>
      </div>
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
  pieces: Piece[],
  actions: Actions,
) {
  const root = createRoot(host, "BuildingWorkspace"),
    store = new ViewStore({ selected: -1, category: "All" });
  flushSync(() =>
    root.render(
      <BuildingWorkspace
        store={store}
        pieces={pieces}
        actions={actions}
        confirmation={confirmation}
      />,
    ),
  );
  return {
    select(selected: number, category: string) {
      const current = store.getSnapshot();
      if (selected !== current.selected || category !== current.category)
        store.publish({ selected, category });
    },
    dispose() {
      root.unmount();
    },
  };
}
