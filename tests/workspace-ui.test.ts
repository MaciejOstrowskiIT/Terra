import "fake-indexeddb/auto";
import { afterEach, expect, it } from "vitest";
import {
  WorldMutationStore,
  IndexedDBMutationRepository,
} from "../src/persistence/WorldMutationStore";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createStationView } from "../src/ui/react/features/stations/StationView";
import { StationWorkspace } from "../src/ui/react/features/stations/StationWorkspace";
import { ViewStore } from "../src/ui/react/bridge/ViewStore";
import { createStorageView } from "../src/ui/react/features/storage/StorageView";
import { StorageWorkspace } from "../src/ui/react/features/storage/StorageWorkspace";
import {
  createCampfireView,
  CampfireWorkspace,
} from "../src/ui/react/features/campfire/CampfireWorkspace";

function stationWorkspace(
  ...args: Parameters<typeof createStationView>
): string {
  const view = createStationView(...args);
  if (!view) return "";
  return renderToStaticMarkup(
    createElement(StationWorkspace, {
      view,
      live: new ViewStore({ status: "", fuel: "", progress: 0 }),
    }),
  );
}
import { materialRequirements } from "../src/ui/WorkspaceParts";
const stores: WorldMutationStore[] = [];
afterEach(() => {
  for (const store of stores.splice(0)) store.dispose();
});
async function setup(type: string) {
  const store = new WorldMutationStore(
    await IndexedDBMutationRepository.open(`workspace-${crypto.randomUUID()}`),
    60000,
  );
  stores.push(store);
  await store.loadSeed("workspace");
  store.buildings.freeBuild = true;
  const placed = store.buildings.place(
    {
      type: type as `terra:${string}`,
      position: [0, 0, 0],
      yaw: 0,
      grounded: true,
      supportIds: [],
    },
    () => ({ ok: true }),
  );
  expect(placed.ok).toBe(true);
  return { store, id: placed.id! };
}
it("uses reservation-aware station previews without consuming items or enqueuing work", async () => {
  const { store, id } = await setup("terra:charcoal-kiln");
  store.inventory.add("wood", 3);
  store.stations.refreshTechnology();
  expect(store.stations.supply(id, "make-charcoal", 3).ok).toBe(true);
  const before = store.buildings.snapshot();
  expect(store.stations.preview(id, "make-charcoal", 3).ok).toBe(true);
  expect(store.buildings.snapshot()).toEqual(before);
  expect(store.stations.view(id)!.jobs).toHaveLength(0);
  expect(store.stations.available(id, "wood")).toBe(3);
  expect(store.stations.enqueue(id, "make-charcoal", 2).ok).toBe(true);
  expect(store.stations.available(id, "wood")).toBe(1);
  expect(store.stations.preview(id, "make-charcoal", 2).ok).toBe(false);
  const html = stationWorkspace(store, id, "craft", "make-charcoal", 0, 2, "");
  expect(html).toContain('data-station-action="enqueue" disabled');
  expect(html).toContain("Processing");
  expect(store.stations.view(id)!.jobs).toHaveLength(1);
});
it("renders actual repair costs, previews immediate repair and disables fully repaired equipment", async () => {
  const { store, id } = await setup("terra:repair-station");
  store.inventory.add("stone-axe", 1);
  store.inventory.add("stone", 20);
  store.inventory.add("fiber", 20);
  store.inventory.atomic((d) => {
    d.slots[0]!.durability = 30;
    return true;
  });
  const html = stationWorkspace(store, id, "repair", "", 0, 1, "");
  expect(html).toContain("Restores 50 durability");
  expect(html).toContain("No fuel or queue is required");
  expect(html).toContain('data-station-action="repair-item">');
  expect(
    store.stations.improve(id, 0, store.inventory.get(0)!.uid, true).ok,
  ).toBe(true);
  expect(stationWorkspace(store, id, "repair", "", 0, 1, "")).toContain(
    'data-station-action="repair-item" disabled',
  );
});
it("escapes search markup and disables production when ingredients are missing", async () => {
  const { store, id } = await setup("terra:furnace");
  const html = stationWorkspace(
    store,
    id,
    "craft",
    "smelt-copper",
    0,
    1,
    '\"><img src=x onerror=alert(1)>',
  );
  expect(html).not.toContain("<img src=x");
  expect(html).toContain("&quot;&gt;&lt;img");
  expect(html).toContain('data-station-action="enqueue" disabled');
  expect(html).toContain('data-station-action="fuel" disabled');
  expect(
    materialRequirements([{ itemId: "wood", quantity: 5 }], () => 2),
  ).toContain("material-card missing");
});

it("renders React storage addresses and hides the unused fuel slot without mutating storage", async () => {
  const { store, id } = await setup("terra:repair-station");
  store.inventory.add("wood", 100);
  const before = store.buildings.snapshot();
  const view = createStorageView(store, id);
  const fuel = view.slots.find(
    (s) => s.side === "container" && s.zone === "fuel",
  );
  expect(fuel?.appearance.hidden).toBe(true);
  expect(view.slots.filter((s) => s.side === "player")).toHaveLength(36);
  const html = renderToStaticMarkup(
    createElement(StorageWorkspace, {
      store: new ViewStore(view),
      onClose() {},
      onMobileTab() {},
    }),
  );
  expect(html).toContain('data-storage-side="player"');
  expect(html).toContain('data-storage-slot="0"');
  expect(html).toContain('data-station-zone="output"');
  expect(store.buildings.snapshot()).toEqual(before);
});

it("reflects atomic transfers in storage snapshots without retaining previous item state", async () => {
  const { store, id } = await setup("storage-box");
  store.inventory.add("wood", 100);
  const before = createStorageView(store, id);
  const uid = store.inventory.get(0)!.uid;
  expect(
    store.buildings.transfer(id, "player", 0, "container", 0, 30, uid).ok,
  ).toBe(true);
  const after = createStorageView(store, id);
  expect(before.slots[0].appearance.quantity).toBe("100");
  expect(after.slots[0].appearance.quantity).toBe("70");
  expect(
    after.slots.find((s) => s.side === "container" && s.appearance.slot === 0)
      ?.appearance.quantity,
  ).toBe("30");
});

it("shows the real campfire cooking job and cancellation through React", async () => {
  const { store, id } = await setup("campfire");
  store.inventory.add("wood", 5);
  store.inventory.add("raw-meat", 1);
  expect(store.survival.addFuel(id)).toBe(true);
  expect(store.survival.cook(id, "raw-meat")).toBe(true);
  const view = createCampfireView(store, id)!;
  expect(view.busy).toBe(true);
  expect(view.canCancel).toBe(true);
  expect(view.canCollect).toBe(false);
  const html = renderToStaticMarkup(
    createElement(CampfireWorkspace, {
      store: new ViewStore({ view, notice: "Ready" }),
      onClose() {},
      onAction() {},
    }),
  );
  expect(html).toContain('id="cook-meat" disabled');
  expect(store.survival.takeFireItem(id, true)).toBe(true);
  expect(createCampfireView(store, id)?.busy).toBe(false);
  expect(store.inventory.count("raw-meat")).toBe(1);
});
