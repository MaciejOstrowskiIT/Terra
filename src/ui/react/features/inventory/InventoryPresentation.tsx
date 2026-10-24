import { memo, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal, flushSync } from "react-dom";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { itemIcon } from "../../../ItemIcons";
import {
  InventoryViewStore,
  type ItemDetailsView,
  type SlotView,
} from "./InventoryViewStore";

/** Only the existing trusted icon renderer supplies markup; item text is escaped by React. */
function ItemArt({ icon, className }: { icon: string; className: string }) {
  return (
    <span
      className={className}
      dangerouslySetInnerHTML={{ __html: icon ? itemIcon(icon) : "" }}
    />
  );
}

export const InventorySlot = memo(function InventorySlot({
  view,
  storageSide,
  stationZone,
}: {
  view: SlotView;
  storageSide?: "player" | "container";
  stationZone?: "input" | "fuel" | "output";
}) {
  const classes = [
    "inventory-slot",
    view.occupied && "occupied",
    view.locked && "reserved",
    view.selected && "selected",
    view.equipped && "equipped",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button
      type="button"
      className={classes}
      draggable={false}
      data-slot={view.slot}
      data-storage-side={storageSide}
      data-storage-slot={storageSide ? view.slot : undefined}
      data-station-zone={stationZone}
      data-item-category={view.category}
      aria-label={view.ariaLabel}
      title={view.name}
      hidden={view.hidden}
    >
      <span className="inventory-slot-key">{view.keyLabel}</span>
      <ItemArt className="inventory-item-icon" icon={view.icon} />
      <span className="inventory-item-quantity">{view.quantity}</span>
      <span
        hidden={view.durability === null}
        className={`inventory-item-durability${view.durability !== null && view.durability <= 25 ? " low" : view.durability !== null && view.durability <= 55 ? " medium" : ""}`}
        style={{ "--durability": `${view.durability ?? 0}%` } as CSSProperties}
      />
      <span className="slot-reserved">RESERVED</span>
    </button>
  );
});

const ItemDetails = memo(function ItemDetails({
  view,
}: {
  view: ItemDetailsView | null;
}) {
  if (!view)
    return (
      <>
        <span className="detail-icon empty-detail">◇</span>
        <div>
          <span className="inventory-eyebrow">
            TRAVEL LIGHT. BUILD YOUR KIT.
          </span>
          <h3>Room for discovery</h3>
          <p>
            Gather trees, boulders and fiber bushes. Empty hotbar slots equip
            your hands.
          </p>
        </div>
      </>
    );
  return (
    <>
      <ItemArt className="detail-icon" icon={view.icon} />
      <div>
        <span className="inventory-eyebrow">{view.category}</span>
        <h3>{view.name}</h3>
        <p>{view.description}</p>
        <span className="item-facts">{view.facts}</span>
      </div>
      {view.weaponFacts && <p className="item-facts">{view.weaponFacts}</p>}
    </>
  );
});

interface PresentationTargets {
  pack: HTMLElement;
  hotbar: HTMLElement;
  armor: HTMLElement;
  details: HTMLElement;
  actions: HTMLElement;
  tooltip: HTMLElement;
  cursor: HTMLElement;
}

function InventoryPresentation({
  store,
  targets,
}: {
  store: InventoryViewStore;
  targets: PresentationTargets;
}) {
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return (
    <>
      {createPortal(
        view.cursor && (
          <>
            <ItemArt icon={view.cursor.icon} className="cursor-art" />
            <b>{view.cursor.quantity}</b>
            <span>{view.cursor.name}</span>
          </>
        ),
        targets.cursor,
      )}
      {createPortal(
        view.slots
          .filter((s) => s.slot < 30)
          .map((slot) => <InventorySlot key={slot.slot} view={slot} />),
        targets.pack,
      )}
      {createPortal(
        view.slots
          .filter((s) => s.slot >= 30 && s.slot < 36)
          .map((slot) => <InventorySlot key={slot.slot} view={slot} />),
        targets.hotbar,
      )}
      {createPortal(
        view.slots
          .filter((s) => s.slot >= 37)
          .map((slot) => <InventorySlot key={slot.slot} view={slot} />),
        targets.armor,
      )}
      {createPortal(<ItemDetails view={view.details} />, targets.details)}
      {createPortal(
        view.tooltip && (
          <>
            <div className="terra-tooltip-heading">
              <ItemArt icon={view.tooltip.icon} className="terra-tooltip-art" />
              <div>
                <small>{view.tooltip.category}</small>
                <strong>{view.tooltip.name}</strong>
              </div>
            </div>
            <p>{view.tooltip.description}</p>
            <span className="terra-tooltip-facts">{view.tooltip.facts}</span>
          </>
        ),
        targets.tooltip,
      )}
      {createPortal(
        <>
          <label>
            Amount{" "}
            <input
              id="transfer-quantity"
              type="number"
              min="1"
              max="200"
              defaultValue="1"
              aria-label="Transfer quantity"
            />
          </label>
          <button type="button" id="take-amount">
            Take amount
          </button>
          <button type="button" id="equip-item">
            Equip / quick move
          </button>
          <button type="button" id="use-item" disabled={view.useDisabled}>
            Use item
          </button>
          <button type="button" id="drop-item" className="danger-action">
            Drop…
          </button>
        </>,
        targets.actions,
      )}
    </>
  );
}

export function mountInventoryPresentation(
  container: HTMLElement,
  store: InventoryViewStore,
  tooltip: HTMLElement,
  cursor: HTMLElement,
): () => void {
  const target = (selector: string): HTMLElement =>
    container.querySelector<HTMLElement>(selector)!;
  const targets: PresentationTargets = {
    pack: target("#inventory-grid"),
    hotbar: target("#inventory-hotbar"),
    armor: target("#inventory-armor"),
    details: target("#selected-item-details"),
    actions: target(".item-actions"),
    tooltip,
    cursor,
  };
  for (const element of Object.values(targets)) element.replaceChildren();
  const host = document.createElement("div");
  host.dataset.reactInventoryPresentation = "";
  host.style.display = "contents";
  container.append(host);
  const root = createRoot(host, "InventoryPresentation");
  // Native handlers are bound immediately after construction and retain their DOM targets.
  flushSync(() =>
    root.render(<InventoryPresentation store={store} targets={targets} />),
  );
  return () => {
    root.unmount();
    host.remove();
  };
}
