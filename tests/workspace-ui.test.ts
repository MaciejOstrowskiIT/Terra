import "fake-indexeddb/auto";
import { afterEach, expect, it } from "vitest";
import {
  WorldMutationStore,
  IndexedDBMutationRepository,
} from "../src/persistence/WorldMutationStore";
import { stationWorkspace } from "../src/ui/StationWorkspaceView";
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
  expect(html).toContain('data-station-action="repair-item" >');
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
