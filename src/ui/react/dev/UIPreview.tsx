import "../../../style.css";
import "../../../styles/90-workspaces.css";
import "../../../styles/95-mobile.css";
import "../styles/tailwind.css";
import { createUIRoot as createRoot } from "../bridge/createUIRoot";
import {
  WorldMutationStore,
  type MutationRepository,
} from "../../../persistence/WorldMutationStore";
import { InventoryUI } from "../../InventoryUI";
import { ContainerUI } from "../../ContainerUI";
import { CampfireUI } from "../../../survival/CampfireUI";

if (!import.meta.env.DEV) throw new Error("UI preview is development-only.");

// Disposable, in-memory game fixture. No saves, renderer, physics or generated terrain.
const repository: MutationRepository = {
  async load() {
    return null;
  },
  async save() {},
  async delete() {},
  close() {},
};
const store = new WorldMutationStore(repository, 60000);
await store.loadSeed("blank");
store.inventory.add("stone-axe", 1);
store.inventory.add("wood", 200);
store.inventory.add("stone", 100);
store.inventory.add("fiber", 100);
store.inventory.add("raw-meat", 5);
store.inventory.atomic((draft) => {
  draft.slots[0]!.durability = 30;
  return true;
});
store.buildings.freeBuild = true;
const fixtures = [
  ["Storage", "storage-box"],
  ["Workbench", "terra:workbench"],
  ["Repair", "terra:repair-station"],
  ["Kiln", "terra:charcoal-kiln"],
  ["Furnace", "terra:furnace"],
  ["Campfire", "campfire"],
] as const;
const ids = new Map<string, string>();
for (const [index, [label, type]] of fixtures.entries()) {
  const placed = store.buildings.place(
    {
      type,
      position: [index * 10, 0, 0],
      yaw: 0,
      grounded: true,
      supportIds: [],
    },
    () => ({ ok: true }),
  );
  if (!placed.ok || !placed.id)
    throw new Error(placed.error ?? `Cannot create ${label} preview`);
  ids.set(label, placed.id);
}
store.stations.refreshTechnology();
const inventory = new InventoryUI(store, () => {
  inventory.hide();
});
const storage = new ContainerUI(store, () => {
  storage.hide();
});
const fire = new CampfireUI(store, () => fire.hide());
function closePanels(): boolean {
  if (!inventory.hide() || !storage.hide()) return false;
  fire.hide();
  return true;
}
const root = createRoot(
  document.getElementById("ui-preview-controls")!,
  "UIPreview",
);
root.render(
  <nav
    aria-label="UI preview"
    style={{
      position: "fixed",
      bottom: 0,
      left: 0,
      right: 0,
      zIndex: 10000,
      background: "#10271f",
      color: "#fff",
      padding: 8,
      display: "flex",
      gap: 8,
      flexWrap: "wrap",
    }}
  >
    <strong>UI preview · no engine</strong>
    <button
      type="button"
      onClick={() => {
        if (closePanels()) inventory.show();
      }}
    >
      Inventory
    </button>
    {fixtures.map(([label]) => (
      <button
        key={label}
        type="button"
        onClick={() => {
          if (closePanels()) {
            if (label === "Campfire") fire.show(ids.get(label)!);
            else storage.show(ids.get(label)!);
          }
        }}
      >
        {label}
      </button>
    ))}
    <button type="button" onClick={closePanels}>
      Close panel
    </button>
    <button
      type="button"
      onClick={() => {
        // Advance only this disposable fixture's clock through the real service updates.
        store.survival.state.realElapsed += 10;
        store.crafting.update();
        store.stations.update();
        inventory.update(0.1);
        storage.update(0.1);
        fire.update(1);
      }}
    >
      Advance 10s
    </button>
  </nav>,
);
storage.show(ids.get("Repair")!);
const timer = window.setInterval(() => {
  inventory.update(0.1);
  storage.update(0.1);
  fire.update(0.1);
}, 100);
function dispose(): void {
  clearInterval(timer);
  inventory.dispose();
  storage.dispose();
  fire.dispose();
  root.unmount();
  store.dispose();
}
window.addEventListener("pagehide", dispose, { once: true });
if (import.meta.hot) import.meta.hot.dispose(dispose);
