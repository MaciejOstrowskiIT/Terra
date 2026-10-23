import "fake-indexeddb/auto";
import { it, expect } from "vitest";
import {
  WorldMutationStore,
  IndexedDBMutationRepository,
} from "../src/persistence/WorldMutationStore";
import { localTestTools } from "../src/debug/TestToolsSettings";
import { serverConfig } from "../server/Config";
import { actionSchema } from "../src/network/Protocol";
const foundation = (x = 0) => ({
  type: "foundation" as const,
  position: [x, 0, 0] as [number, number, number],
  yaw: 0,
  grounded: true,
  supportIds: [],
});
it("gives whole item quantities atomically and refuses invalid or overfull grants", async () => {
  const repository = await IndexedDBMutationRepository.open(
      `tools-${crypto.randomUUID()}`,
    ),
    store = new WorldMutationStore(repository, 60000);
  await store.loadSeed("tools");
  const tools = localTestTools(store);
  expect((await tools.grant("wood", 100)).ok).toBe(true);
  expect(store.inventory.count("wood")).toBe(100);
  expect((await tools.grant("unknown", 1)).ok).toBe(false);
  expect((await tools.grant("wood", -1)).ok).toBe(false);
  const before = store.inventory.snapshot();
  expect((await tools.grant("stone-axe", 100)).ok).toBe(false);
  expect(store.inventory.snapshot()).toEqual(before);
  await store.flush();
  await store.loadSeed("tools");
  expect(store.inventory.count("wood")).toBe(100);
  await store.flush();
  store.dispose();
});
it("free placements still validate, preserve inventory, earn no XP and retain no-refund provenance after reload", async () => {
  const repository = await IndexedDBMutationRepository.open(
      `tools-building-${crypto.randomUUID()}`,
    ),
    store = new WorldMutationStore(repository, 60000);
  await store.loadSeed("tools-building");
  const tools = localTestTools(store);
  expect(store.buildings.place(foundation(), () => ({ ok: true })).ok).toBe(
    false,
  );
  await tools.setFreeBuild(true);
  expect(
    store.buildings.place(foundation(), () => ({
      ok: false,
      error: "Obstructed",
    })).ok,
  ).toBe(false);
  const inventory = store.inventory.snapshot(),
    placed = store.buildings.place(foundation(), () => ({ ok: true }));
  expect(placed.ok).toBe(true);
  expect(store.buildings.get(placed.id!)?.testBuilt).toBe(true);
  expect(store.inventory.snapshot()).toEqual(inventory);
  expect(store.progression.xpOf("terra:building")).toBe(0);
  await store.flush();
  await store.loadSeed("tools-building");
  expect(store.buildings.freeBuild).toBe(false);
  expect(store.buildings.demolitionPreview(placed.id!).refund).toEqual([]);
  expect(store.buildings.demolish(placed.id!, true).ok).toBe(true);
  expect(store.inventory.count("wood")).toBe(0);
  await store.flush();
  store.dispose();
});
it("server testing defaults off and validates grant payloads without trusting an admin boolean", () => {
  expect(serverConfig({}).TEST_TOOLS_ENABLED).toBe(false);
  expect(serverConfig({ TEST_TOOLS_ENABLED: "true" }).TEST_TOOLS_ENABLED).toBe(
    true,
  );
  for (const quantity of [-1, 0, 1.5, 10001])
    expect(
      actionSchema.safeParse({
        seq: 1,
        command: { type: "testGrant", item: "wood", quantity },
      }).success,
    ).toBe(false);
  expect(
    actionSchema.safeParse({
      seq: 1,
      command: { type: "testFreeBuild", enabled: true, admin: true },
    }).success,
  ).toBe(false);
});
