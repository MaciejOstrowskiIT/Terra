import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { WorkspaceHeader } from "../../components/WorkspaceHeader";
import { LegacyIsland } from "../../components/LegacyIsland";

/** First migration boundary: native slots/crafting keep their existing transactions. */
export function mountInventoryWorkspace(
  container: HTMLElement,
  body: HTMLElement,
  dropConfirmation: HTMLElement,
  onClose: () => void,
): () => void {
  // Detach before React replaces the temporary template in the container.
  body.remove();
  dropConfirmation.remove();
  const root = createRoot(container);
  const content = [body];
  const confirmation = [dropConfirmation];
  flushSync(() => root.render(
    <div className="inventory-shell" data-react-workspace="inventory">
      <WorkspaceHeader
        title="Inventory"
        description="Manage your items, equipment and survival condition."
        closeLabel="Close inventory"
        onClose={onClose}
      />
      <LegacyIsland nodes={content} />
      <footer className="inventory-footer">
        <p><b>LMB</b> pick / place · <b>RMB</b> split / place one · <b>SHIFT + click</b> quick move · drag to move</p>
        {/* The controller owns this status text until its snapshot store migrates. */}
        <span id="inventory-notice" role="status" aria-live="polite" ref={(node) => {
          if (node) node.textContent = "Your next journey starts here.";
        }} />
      </footer>
      <LegacyIsland nodes={confirmation} />
    </div>,
  ));
  // Startup queries need the DOM synchronously; subsequent gameplay never re-renders this root.
  return () => root.unmount();
}
