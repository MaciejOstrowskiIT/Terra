import { useState, useSyncExternalStore } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { flushSync } from "react-dom";
import { ViewStore } from "../../bridge/ViewStore";
import { WorkspaceHeader } from "../../components/WorkspaceHeader";
import { InventorySlot } from "../inventory/InventoryPresentation";
import type { StorageView } from "./StorageView";

export function StorageWorkspace({
  store,
  onClose,
  onMobileTab,
}: {
  store: ViewStore<StorageView>;
  onClose: () => void;
  onMobileTab: (tab: string) => void;
}) {
  const view = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const [tab, setTab] = useState("pack");
  return (
    <div className="inventory-shell">
      <WorkspaceHeader
        title={view.title}
        description={view.eyebrow}
        closeLabel="Close storage"
        onClose={onClose}
      />
      <nav className="mobile-workspace-tabs" aria-label="Workspace sections">
        {[
          ["pack", "Your inventory"],
          ["station", "Station / storage"],
        ].map(([id, title]) => (
          <button
            type="button"
            key={id}
            aria-pressed={id === tab}
            onClick={() => {
              onMobileTab(id);
              setTab(id);
            }}
          >
            {title}
          </button>
        ))}
      </nav>
      <div className="storage-body">
        <section>
          <div className="inventory-section-heading">
            <h2>
              Your pack <span>30 + 6 SLOTS</span>
            </h2>
            <span id="storage-player-count">{view.playerCount}</span>
          </div>
          <div id="storage-player-grid" className="inventory-grid">
            {view.slots
              .filter((s) => s.side === "player" && s.appearance.slot < 30)
              .map((s) => (
                <InventorySlot
                  key={s.appearance.slot}
                  view={s.appearance}
                  storageSide={s.side}
                />
              ))}
          </div>
          <div className="inventory-section-heading hotbar-heading">
            <h2>
              Quick access <span>1 — 6</span>
            </h2>
          </div>
          <div id="storage-hotbar" className="inventory-grid">
            {view.slots
              .filter((s) => s.side === "player" && s.appearance.slot >= 30)
              .map((s) => (
                <InventorySlot
                  key={s.appearance.slot}
                  view={s.appearance}
                  storageSide={s.side}
                />
              ))}
          </div>
        </section>
        <section>
          <div className="inventory-section-heading">
            <h2 id="storage-container-title">{view.containerTitle}</h2>
            <span id="storage-box-count">{view.containerCount}</span>
          </div>
          <div id="storage-box-grid" className="inventory-grid">
            {view.slots
              .filter((s) => s.side === "container")
              .map((s) => (
                <InventorySlot
                  key={s.appearance.slot}
                  view={s.appearance}
                  storageSide={s.side}
                  stationZone={s.zone}
                />
              ))}
          </div>
          <div className="storage-details" hidden={view.isStation}>
            <span className="inventory-eyebrow">
              YOUR SUPPLIES, SAFELY KEPT
            </span>
            <h3 id="storage-selected-name">{view.selectedName}</h3>
            <p id="storage-selected-description">{view.selectedDescription}</p>
            <p>
              Empty this box before demolishing it or any supporting structure.
            </p>
            <small id="storage-save-state">{view.saveStatus}</small>
          </div>
          <div className="station-host" style={{ display: "contents" }} />
        </section>
      </div>
      <div className="mobile-storage-actions">
        <p>
          Tap a stack, then transfer it. For precise moves, pick it up and tap
          its destination.
        </p>
        <button type="button" data-touch-transfer="">
          Quick transfer
        </button>
        <button type="button" data-touch-take="">
          Pick up stack
        </button>
        <button type="button" data-touch-split="">
          Split half
        </button>
      </div>
      <footer className="inventory-footer">
        <p>
          <b>LMB</b> pick / place · <b>RMB</b> split / one ·{" "}
          <b>SHIFT + click</b> quick transfer · drag to move
        </p>
        <span id="storage-notice" role="status" aria-live="polite">
          {view.notice}
        </span>
      </footer>
    </div>
  );
}
export function mountStorageWorkspace(
  container: HTMLElement,
  initial: StorageView,
  onClose: () => void,
) {
  const store = new ViewStore(initial);
  container.dataset.mobileView = "pack";
  container.dataset.reactStorage = "";
  const root = createRoot(container, "StorageWorkspace");
  flushSync(() =>
    root.render(
      <StorageWorkspace
        store={store}
        onClose={onClose}
        onMobileTab={(tab) => {
          container.dataset.mobileView = tab;
        }}
      />,
    ),
  );
  return {
    publish(view: StorageView) {
      const previous = store.getSnapshot();
      flushSync(() =>
        store.publish({
          ...view,
          selectedName: previous.selectedName,
          selectedDescription: previous.selectedDescription,
          notice: previous.notice,
        }),
      );
    },
    text(id: string, value: string) {
      const fields: Record<
        string,
        keyof Pick<
          StorageView,
          "selectedName" | "selectedDescription" | "saveStatus" | "notice"
        >
      > = {
        "storage-selected-name": "selectedName",
        "storage-selected-description": "selectedDescription",
        "storage-save-state": "saveStatus",
        "storage-notice": "notice",
      };
      const field = fields[id];
      if (!field) throw new Error(`Unmapped storage presentation text: ${id}`);
      const previous = store.getSnapshot();
      if (previous[field] !== value)
        flushSync(() => store.publish({ ...previous, [field]: value }));
    },
    dispose() {
      root.unmount();
    },
  };
}
