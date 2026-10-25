import { useEffect, useRef, useState } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { flushSync } from "react-dom";
import { WorkspaceHeader } from "../../components/WorkspaceHeader";
import { BoundElement } from "../../bridge/UIBindings";
function InventoryWorkspace({
  container,
  onClose,
}: {
  container: HTMLElement;
  onClose: () => void;
}) {
  const [tab, setTab] = useState("pack");
  const sheet = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const media = matchMedia("(max-width: 600px)");
    const update = () => {
      if (sheet.current) sheet.current.open = !media.matches;
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return (
    <div className="inventory-shell">
      <WorkspaceHeader
        title="Inventory"
        description="Manage your items, equipment and survival condition."
        closeLabel="Close inventory"
        onClose={onClose}
      />
      <div className="inventory-body">
        <nav className="mobile-workspace-tabs" aria-label="Workspace sections">
          {[
            ["pack", "Inventory"],
            ["craft", "Crafting"],
            ["equipment", "Equipment"],
          ].map(([id, name]) => (
            <button
              type="button"
              key={id}
              aria-pressed={tab === id}
              onClick={() => {
                container.dataset.mobileView = id;
                setTab(id);
              }}
            >
              {name}
            </button>
          ))}
        </nav>
        <div data-equipment-host="" style={{ display: "contents" }} />
        <section className="pack-column" aria-label="Backpack">
          <div className="inventory-section-heading">
            <h2>
              Inventory <span>30 SLOTS</span>
            </h2>
            <BoundElement as="span" id="pack-capacity" />
          </div>
          <select
            className="pack-filter"
            aria-label="Filter inventory"
            defaultValue="all"
          >
            {[
              ["all", "All items"],
              ["tool", "Tools & weapons"],
              ["resource", "Materials"],
              ["consumable", "Food & supplies"],
              ["placeable", "Placeables"],
              ["armor", "Armor"],
            ].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <input
            type="search"
            className="pack-search"
            placeholder="Search inventory…"
            aria-label="Search inventory"
          />
          <div
            id="inventory-grid"
            className="inventory-grid"
            role="group"
            aria-label="Main inventory slots"
          />
          <div className="inventory-section-heading hotbar-heading">
            <h2>
              Quick access <span>1 — 6</span>
            </h2>
            <span>Selected slot equips your tool</span>
          </div>
          <div
            id="inventory-hotbar"
            className="inventory-grid"
            role="group"
            aria-label="Inventory hotbar"
          />
          <details ref={sheet} className="mobile-item-sheet">
            <summary>
              Selected item · actions <span>⌃</span>
            </summary>
            <div id="selected-item-details" className="selected-item-details" />
            <div className="item-actions" />
          </details>
          <BoundElement as="button" id="recover-supplies" hidden>
            Recover migrated supplies
          </BoundElement>
        </section>
        <section className="craft-column" aria-label="Crafting" />
      </div>
      <footer className="inventory-footer">
        <p>
          <b>LMB</b> pick / place · <b>RMB</b> split / place one ·{" "}
          <b>SHIFT + click</b> quick move · drag to move
        </p>
        <BoundElement
          as="span"
          id="inventory-notice"
          role="status"
          aria-live="polite"
        >
          Your next journey starts here.
        </BoundElement>
      </footer>
      <BoundElement
        as="div"
        id="drop-confirmation"
        className="drop-confirmation"
        role="alertdialog"
        aria-label="Confirm item drop"
        hidden
      >
        <div>
          <h2>Leave this item behind?</h2>
          <BoundElement as="p" id="drop-description" />
          <p>
            It will be removed permanently. World drops arrive in a later stage.
          </p>
          <button type="button" id="cancel-drop">
            Keep item
          </button>
          <button type="button" id="confirm-drop" className="danger-action">
            Remove item
          </button>
        </div>
      </BoundElement>
    </div>
  );
}
export function mountInventoryWorkspace(
  container: HTMLElement,
  onClose: () => void,
): () => void {
  const root = createRoot(container, "mountInventoryWorkspace");
  container.dataset.mobileView = "pack";
  flushSync(() =>
    root.render(<InventoryWorkspace container={container} onClose={onClose} />),
  );
  return () => root.unmount();
}
