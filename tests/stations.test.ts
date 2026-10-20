import "fake-indexeddb/auto";
import RAPIER from "@dimforge/rapier3d-compat";
import workshopExample from "../public/mods/workshop-example/mod.json?raw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Scene, PerspectiveCamera } from "three/webgpu";
import {
  WorldMutationStore,
  readSave,
  SAVE_VERSION,
  type WorldSave,
  type MutationRepository,
} from "../src/persistence/WorldMutationStore";
import { defaultConfig } from "../src/world/types";
import {
  stationRegistry,
  fuelRegistry,
  repairRegistry,
} from "../src/crafting/StationRegistry";
import { stationSlots } from "../src/crafting/StationService";
import {
  itemMaximum,
  itemLevel,
  effectiveItem,
} from "../src/crafting/EquipmentStats";
import { recipeRegistry } from "../src/crafting/RecipeRegistry";
import { makeItem } from "../src/inventory/InventoryService";
import {
  captureCatalog,
  commitCatalog,
  validateCatalog,
} from "../src/mods/ModCatalog";
import { prepareMods, installMods } from "../src/mods/ModLoader";
import { modSession } from "../src/mods/ModSession";
import { itemRegistry } from "../src/items/ItemRegistry";
import { PhysicsWorld } from "../src/physics/PhysicsWorld";
import { BuildingPhysics } from "../src/building/BuildingPhysics";
import { BuildingGeometry } from "../src/building/BuildingGeometry";
import { InteractionSystem } from "../src/interaction/InteractionSystem";
import type { BuildingType } from "../src/building/BuildingRegistry";
import { StationEffects } from "../src/crafting/StationEffects";
import { Vector3 } from "three/webgpu";
import type { AnimalAudio } from "../src/wildlife/AnimalAudio";
const baseline = captureCatalog(),
  stores: WorldMutationStore[] = [];
const repo = () => {
  const records = new Map<string, WorldSave>();
  return {
    records,
    load: async (seed: string) => structuredClone(records.get(seed)),
    save: async (s: WorldSave) => {
      records.set(s.seed, structuredClone(s));
    },
    delete: async (seed: string) => {
      records.delete(seed);
    },
    close() {},
  } satisfies MutationRepository & { records: Map<string, WorldSave> };
};
const setup = async (repository = repo(), seed = "station-world") => {
  const s = new WorldMutationStore(repository, 60000);
  stores.push(s);
  await s.loadSeed(seed, defaultConfig);
  return s;
};
const place = (s: WorldMutationStore, type: string, x = 0) => {
  const d = stationRegistry.get(type)!;
  expect(s.inventory.add(d.itemId, 1).ok).toBe(true);
  const p = s.buildings.place(
    {
      type: type as BuildingType,
      position: [x, 0, 0],
      yaw: 0,
      grounded: true,
      supportIds: [],
    },
    () => ({ ok: true }),
  );
  expect(p.ok, p.error).toBe(true);
  return p.id!;
};
const add = (s: WorldMutationStore, items: Record<string, number>) => {
  for (const [id, q] of Object.entries(items))
    expect(s.inventory.add(id, q).ok, id).toBe(true);
};
const advance = (s: WorldMutationStore, seconds: number) => {
  s.survival.state.realElapsed += seconds;
  s.stations.update();
};
const fuel = (s: WorldMutationStore, id: string, item: string, q = 1) => {
  add(s, { [item]: q });
  const slot = s.inventory.slots.findIndex((a) => a?.itemId === item);
  expect(
    s.buildings.transfer(
      id,
      "player",
      slot,
      "container",
      stationSlots(s.stations.definition(id)!).fuel,
      q,
    ).ok,
  ).toBe(true);
};
const queue = (s: WorldMutationStore, id: string, recipe: string, q = 1) => {
  expect(s.stations.supply(id, recipe, q).ok).toBe(true);
  const result = s.stations.enqueue(id, recipe, q);
  expect(result.ok, result.error).toBe(true);
};
const output = (s: WorldMutationStore, id: string, item: string) => {
  const p = s.buildings.get(id)!,
    d = s.stations.definition(id)!;
  return stationSlots(d).outputs.reduce(
    (n, i) =>
      n +
      (p.container!.slots[i]?.itemId === item
        ? p.container!.slots[i]!.quantity
        : 0),
    0,
  );
};
afterEach(() => {
  for (const s of stores.splice(0)) s.dispose();
  commitCatalog(baseline);
  modSession.configure([]);
});
describe("Stage 13 station progression and transactions", () => {
  it.each([
    "terra:workbench",
    "terra:furnace",
    "terra:forge",
    "terra:charcoal-kiln",
    "terra:repair-station",
  ])(
    "places %s through the existing building system with storage and a recognizable model",
    async (type) => {
      const s = await setup(),
        id = place(s, type),
        geometry = new BuildingGeometry(),
        g = geometry.get(type as BuildingType);
      try {
        expect(s.buildings.get(id)?.container?.slots).toHaveLength(40);
        expect(g.getAttribute("position").count).toBeGreaterThan(100);
        expect(Number.isFinite(g.boundingSphere!.radius)).toBe(true);
      } finally {
        geometry.dispose();
      }
    },
  );
  it("registers real colliders and nearby E interaction through BuildingPhysics", async () => {
    const s = await setup(),
      id = place(s, "terra:workbench"),
      physics = await PhysicsWorld.create(),
      camera = new PerspectiveCamera(),
      interaction = new InteractionSystem(physics, camera),
      adapter = new BuildingPhysics(physics, s.buildings, interaction),
      used = vi.fn();
    try {
      adapter.onInteract = used;
      adapter.reconcile([s.buildings.get(id)!]);
      expect(adapter.active.get(id)?.length).toBeGreaterThan(0);
      const target = [...interaction.targets.values()][0];
      expect(target.prompt).toContain("Workbench");
      expect(target.range).toBe(3);
      target.interact();
      expect(used).toHaveBeenCalledWith(id);
      const exclude = physics.world.createCollider(
        RAPIER.ColliderDesc.capsule(0.3, 0.5).setTranslation(0, 10, 0),
      );
      camera.position.set(0, 0.65, 3);
      camera.lookAt(0, 0.65, 0);
      physics.world.step();
      interaction.update(exclude);
      expect(interaction.current).toBe(target);
      target.range = 1;
      interaction.update(exclude);
      expect(interaction.current).toBeNull();
    } finally {
      adapter.clear();
      physics.dispose();
    }
  });
  it("requires a workbench for improved equipment and rejects missing ingredients atomically", async () => {
    const s = await setup();
    expect(s.crafting.preview("reinforced-pickaxe", 1).ok).toBe(false);
    const id = place(s, "terra:workbench"),
      before = s.snapshot();
    expect(s.stations.supply(id, "reinforced-pickaxe").ok).toBe(false);
    expect(s.inventory.snapshot()).toEqual(before.inventory);
    add(s, { wood: 8, stone: 16, "fiber-rope": 3 });
    queue(s, id, "reinforced-pickaxe");
    advance(s, 6);
    expect(output(s, id, "reinforced-pickaxe")).toBe(1);
    expect(s.stations.state.unlocked).toContain("terra:workshop");
  });
  it.each([
    ["smelt-copper", "copper-ore", "copper-ingot", 12],
    ["smelt-tin", "tin-ore", "tin-ingot", 10],
  ] as const)(
    "processes %s with charcoal and exactly one input consumption",
    async (recipe, ore, ingot, seconds) => {
      const s = await setup();
      place(s, "terra:workbench", 5);
      const id = place(s, "terra:furnace");
      add(s, { [ore]: 2 });
      fuel(s, id, "charcoal");
      queue(s, id, recipe, 2);
      advance(s, seconds * 2);
      expect(output(s, id, ingot)).toBe(2);
      expect(s.inventory.count(ore)).toBe(0);
      expect(s.stations.view(id)!.state.burnLeft).toBeCloseTo(60 - seconds * 2);
      advance(s, 100);
      expect(output(s, id, ingot)).toBe(2);
    },
  );
  it("produces charcoal from input wood, with separate fuel inventory", async () => {
    const s = await setup(),
      id = place(s, "terra:charcoal-kiln");
    add(s, { wood: 3 });
    queue(s, id, "make-charcoal", 3);
    fuel(s, id, "wood", 1);
    advance(s, 24);
    expect(output(s, id, "charcoal")).toBe(3);
    expect(s.inventory.count("wood")).toBe(0);
    expect(s.stations.view(id)!.state.burnLeft).toBeCloseTo(6);
  });
  it("pauses without fuel, resumes with persistent partial fuel and never consumes it twice", async () => {
    const s = await setup();
    place(s, "terra:workbench", 5);
    const id = place(s, "terra:furnace");
    add(s, { "copper-ore": 6 });
    queue(s, id, "smelt-copper", 6);
    advance(s, 40);
    expect(output(s, id, "copper-ingot")).toBe(0);
    expect(s.stations.view(id)!.state.workMs).toBe(0);
    fuel(s, id, "charcoal");
    advance(s, 60);
    expect(output(s, id, "copper-ingot")).toBe(0);
    expect(s.stations.view(id)!.state.workMs).toBe(60000);
    advance(s, 10);
    expect(s.stations.view(id)!.state.workMs).toBe(60000);
    fuel(s, id, "charcoal");
    advance(s, 12);
    expect(output(s, id, "copper-ingot")).toBe(6);
  });
  it("refuses jobs with full output storage without consuming ore or fuel", async () => {
    const s = await setup();
    place(s, "terra:workbench", 5);
    const id = place(s, "terra:furnace");
    add(s, { "copper-ore": 1 });
    fuel(s, id, "charcoal");
    expect(s.stations.supply(id, "smelt-copper").ok).toBe(true);
    const draft = s.inventory.snapshot(),
      box = s.buildings.get(id)!.container!;
    for (const i of stationSlots(s.stations.definition(id)!).outputs)
      box.slots[i] = makeItem(draft, "copper-ingot", 100);
    s.inventory.restore(draft);
    const before = structuredClone(box);
    expect(s.stations.enqueue(id, "smelt-copper").ok).toBe(false);
    advance(s, 20);
    expect(box.slots).toEqual(before.slots);
    expect(s.stations.view(id)!.state.burnLeft).toBe(0);
  });
  it("reserves input and output slots, rejects wrong fuel and allows completed output collection", async () => {
    const s = await setup();
    place(s, "terra:workbench", 5);
    const id = place(s, "terra:furnace");
    add(s, { "copper-ore": 1, wood: 2 });
    const w = s.inventory.slots.findIndex((a) => a?.itemId === "wood");
    expect(s.buildings.transfer(id, "player", w, "container", 8, 1).ok).toBe(
      false,
    );
    queue(s, id, "smelt-copper");
    expect(s.buildings.quickTransfer(id, "container", 0).ok).toBe(false);
    fuel(s, id, "charcoal");
    advance(s, 12);
    expect(s.buildings.quickTransfer(id, "container", 9).ok).toBe(true);
    expect(s.inventory.count("copper-ingot")).toBe(1);
    expect(output(s, id, "copper-ingot")).toBe(0);
  });
  it("cancels reservations with ingredients intact and cannot refund them twice", async () => {
    const s = await setup(),
      id = place(s, "terra:charcoal-kiln");
    add(s, { wood: 2 });
    queue(s, id, "make-charcoal", 2);
    const job = s.stations.view(id)!.jobs[0];
    expect(s.stations.cancel(id, job.id).ok).toBe(true);
    expect(s.stations.cancel(id, job.id).ok).toBe(false);
    expect(s.buildings.quickTransfer(id, "container", 0).ok).toBe(true);
    expect(s.inventory.count("wood")).toBe(2);
    advance(s, 100);
    expect(output(s, id, "charcoal")).toBe(0);
  });
  it("unlocks bronze, alloys 2 copper + 1 tin into 3 bronze, and gates iron behind a forge upgrade", async () => {
    const s = await setup();
    place(s, "terra:workbench", 6);
    const furnace = place(s, "terra:furnace", 12),
      forge = place(s, "terra:forge");
    add(s, { "copper-ingot": 2, "tin-ingot": 1 });
    queue(s, forge, "bronze-ingot");
    expect(
      s.stations.recipeLock(recipeRegistry.get("smelt-iron")!, furnace),
    ).toContain("Iron Age");
    advance(s, 8);
    expect(output(s, forge, "bronze-ingot")).toBe(3);
    add(s, { "bronze-ingot": 6, stone: 10 });
    expect(s.stations.upgradeStation(forge).ok).toBe(true);
    expect(s.stations.state.unlocked).toContain("terra:iron-age");
    add(s, { "iron-ore": 1 });
    fuel(s, furnace, "charcoal");
    queue(s, furnace, "smelt-iron");
    advance(s, 18);
    expect(output(s, furnace, "iron-ingot")).toBe(1);
  });
  it("keeps UID, metadata and durability proportion when upgrading, with real harvesting stats", async () => {
    const s = await setup(),
      id = place(s, "terra:workbench");
    add(s, { "stone-axe": 1, stone: 40, fiber: 40 });
    const slot = s.inventory.slots.findIndex((a) => a?.itemId === "stone-axe");
    s.inventory.atomic((d) => {
      d.slots[slot]!.durability = 40;
      d.slots[slot]!.metadata = { owner: "fixture" };
      return true;
    });
    const uid = s.inventory.get(slot)!.uid;
    expect(s.stations.improve(id, slot, "stale").ok).toBe(false);
    expect(s.stations.improve(id, slot, uid).ok).toBe(true);
    const a = s.inventory.get(slot)!;
    expect(a.uid).toBe(uid);
    expect(a.metadata?.owner).toBe("fixture");
    expect(itemLevel(a)).toBe(2);
    expect(itemMaximum(a)).toBe(100);
    expect(a.durability).toBe(50);
    expect(effectiveItem(a).damage?.tree).toBe(48);
    expect(s.inventory.count("stone-axe")).toBe(1);
    expect(s.stations.improve(id, slot, uid).ok).toBe(true);
    expect(s.stations.improve(id, slot, uid).ok).toBe(true);
    const before = s.inventory.snapshot();
    expect(s.stations.improve(id, slot, uid).ok).toBe(false);
    expect(s.inventory.snapshot()).toEqual(before);
  });
  it("repairs missing durability with proportional costs, preserving level and instance identity", async () => {
    const s = await setup(),
      bench = place(s, "terra:workbench"),
      repair = place(s, "terra:repair-station", 5);
    add(s, { "stone-axe": 1, stone: 10, fiber: 10 });
    const slot = s.inventory.slots.findIndex((a) => a?.itemId === "stone-axe"),
      uid = s.inventory.get(slot)!.uid;
    expect(s.stations.improve(bench, slot, uid).ok).toBe(true);
    s.inventory.atomic((d) => {
      d.slots[slot]!.durability = 50;
      return true;
    });
    const before = s.inventory.count("stone");
    expect(s.stations.improve(repair, slot, uid, true).ok).toBe(true);
    expect(s.inventory.get(slot)?.durability).toBe(100);
    expect(itemLevel(s.inventory.get(slot))).toBe(2);
    expect(s.inventory.count("stone")).toBe(before - 2);
    expect(s.stations.improve(repair, slot, uid, true).ok).toBe(false);
  });
  it("supports configured partial repairs without exceeding the maximum", async () => {
    repairRegistry.replaceAll(
      repairRegistry
        .all()
        .map((r) =>
          r.id === "terra:stone-repairs" ? { ...r, partial: true } : r,
        ),
    );
    const s = await setup(),
      id = place(s, "terra:repair-station");
    add(s, { "stone-axe": 1, stone: 1, fiber: 1 });
    const slot = s.inventory.slots.findIndex((a) => a?.itemId === "stone-axe");
    s.inventory.atomic((d) => {
      d.slots[slot]!.durability = 1;
      return true;
    });
    const a = s.inventory.get(slot)!;
    expect(s.stations.improve(id, slot, a.uid, true).ok).toBe(true);
    expect(s.inventory.get(slot)!.durability).toBeGreaterThan(1);
    expect(s.inventory.get(slot)!.durability).toBeLessThan(80);
  });
  it("never consumes the repair target when a mod uses matching equipment as a material", async () => {
    repairRegistry.replaceAll(
      repairRegistry
        .all()
        .map((r) =>
          r.id === "terra:stone-repairs"
            ? { ...r, costs: [{ itemId: "stone-axe", quantity: 1 }] }
            : r,
        ),
    );
    const s = await setup(),
      id = place(s, "terra:repair-station");
    add(s, { "stone-axe": 1 });
    const slot = s.inventory.slots.findIndex((a) => a?.itemId === "stone-axe");
    s.inventory.atomic((d) => {
      d.slots[slot]!.durability = 10;
      return true;
    });
    const uid = s.inventory.get(slot)!.uid,
      before = s.inventory.snapshot();
    expect(s.stations.improve(id, slot, uid, true).ok).toBe(false);
    expect(s.inventory.snapshot()).toEqual(before);
    add(s, { "stone-axe": 1 });
    expect(s.stations.improve(id, slot, uid, true).ok).toBe(true);
    expect(s.inventory.count("stone-axe")).toBe(1);
    expect(s.inventory.get(slot)!.uid).toBe(uid);
    expect(s.inventory.get(slot)!.durability).toBe(80);
  });
  it("restores queues and partial fuel once, pauses offline, isolates seeds and retains progress without a loaded mesh", async () => {
    const repository = repo(),
      s = await setup(repository);
    place(s, "terra:workbench", 5);
    const id = place(s, "terra:furnace");
    add(s, { "copper-ore": 2 });
    fuel(s, id, "charcoal");
    queue(s, id, "smelt-copper", 2);
    advance(s, 5);
    await s.flush();
    const snapshot = structuredClone(repository.records.get(s.seed)!);
    expect(snapshot.technology?.stations[id].workMs).toBe(5000);
    await s.loadSeed("other", defaultConfig);
    expect(s.stations.state.stations).toEqual({});
    await s.loadSeed("station-world", defaultConfig);
    expect(s.stations.view(id)!.state.workMs).toBe(5000);
    s.stations.update();
    expect(s.stations.view(id)!.state.workMs).toBe(5000);
    advance(s, 19);
    expect(output(s, id, "copper-ingot")).toBe(2);
    await s.flush();
    const second = await setup(repository);
    expect(output(second, id, "copper-ingot")).toBe(2);
    advance(second, 200);
    expect(output(second, id, "copper-ingot")).toBe(2);
  });
  it("runs production independently from frame subdivision", async () => {
    const a = await setup(repo(), "frame-a"),
      b = await setup(repo(), "frame-b");
    for (const s of [a, b]) {
      place(s, "terra:workbench", 5);
      const id = place(s, "terra:furnace");
      add(s, { "copper-ore": 2 });
      fuel(s, id, "charcoal");
      queue(s, id, "smelt-copper", 2);
    }
    advance(a, 24);
    for (let i = 0; i < 1440; i++) advance(b, 1 / 60);
    const av = Object.values(a.stations.state.stations).find(
        (s) => s.burnLeft > 0,
      )!,
      bv = Object.values(b.stations.state.stations).find(
        (s) => s.burnLeft > 0,
      )!;
    expect(bv.workMs).toBeCloseTo(av.workMs, -3);
    advance(b, 0.25);
    expect(
      [...b.buildings.pieces.values()].some((p) =>
        p.container?.slots.some(
          (a) => a?.itemId === "copper-ingot" && a.quantity === 2,
        ),
      ),
    ).toBe(true);
  });
  it("migrates schema 10 with inventory, terrain, structures and item IDs intact", async () => {
    const s = await setup();
    add(s, { wood: 22, "iron-sword": 1 });
    const old = { ...s.snapshot(), version: 10, technology: undefined };
    const migrated = readSave(old, s.seed);
    expect(migrated.migrated).toBe(true);
    expect(migrated.data.version).toBe(SAVE_VERSION);
    expect(migrated.data.inventory).toEqual(s.inventory.snapshot());
    expect(migrated.data.generation).toEqual(s.generation);
  });
  it("registers validated JSON mod stations and recipes and rejects missing dependencies, bad fuel and duplicate IDs", () => {
    expect(
      prepareMods(
        [
          {
            manifest: JSON.parse(workshopExample),
            fingerprint: "example",
            source: "workshop-example/mod.json",
          },
        ],
        baseline,
      ).catalog.stations["workshop-example:compact-furnace"].inputSlots,
    ).toBe(4);
    const d = structuredClone(stationRegistry.get("terra:workbench")!),
      item = structuredClone(itemRegistry.get("workbench")!);
    d.id = "stationmod:bench";
    d.itemId = "stationmod:bench";
    item.id = d.itemId;
    const manifest = {
      apiVersion: 1 as const,
      id: "stationmod",
      name: "Station mod",
      version: "1.0.0",
      content: {
        stations: { add: [d] },
        items: { add: [item] },
        recipes: {
          add: [
            {
              id: "stationmod:rope",
              name: "Workshop rope",
              category: "materials" as const,
              ingredients: [{ itemId: "fiber", quantity: 2 }],
              output: { itemId: "fiber-rope", quantity: 1 },
              craftTime: 2,
              station: d.id,
            },
          ],
        },
      },
    };
    const loaded = { manifest, fingerprint: "fixture", source: "fixture" };
    const prepared = prepareMods([loaded]);
    installMods(prepared);
    expect(stationRegistry.get(d.id)?.model).toBe("workbench");
    expect(recipeRegistry.get("stationmod:rope")?.station).toBe(d.id);
    expect(() => prepareMods([loaded])).toThrow("Duplicate");
    expect(() =>
      prepareMods(
        [
          {
            ...loaded,
            manifest: { ...manifest, dependencies: { absent: "1.0.0" } },
          },
        ],
        baseline,
      ),
    ).toThrow();
    const bad = structuredClone(prepared.catalog);
    bad.stations[d.id].fuels = ["missing:fuel"];
    expect(() => validateCatalog(bad)).toThrow();
  });
  it("rejects restored output reservations outside the station output segment", async () => {
    const s = await setup();
    place(s, "terra:workbench", 5);
    const id = place(s, "terra:furnace");
    add(s, { "copper-ore": 1 });
    queue(s, id, "smelt-copper");
    const saved = s.stations.snapshot();
    saved.stations[id].jobs.jobs[0].outputs[0].slot = 7;
    s.stations.restore(saved);
    expect(s.stations.view(id)!.jobs).toHaveLength(0);
    expect(s.stations.supply(id, "smelt-copper").ok).toBe(true);
  });
  it("accounts for distinct fuel energy and burn duration without requiring temperature", async () => {
    fuelRegistry.replaceAll(
      fuelRegistry
        .all()
        .map((f) =>
          f.id === "terra:charcoal"
            ? { ...f, energy: 500, duration: 5, temperature: undefined }
            : f,
        ),
    );
    const s = await setup();
    place(s, "terra:workbench", 5);
    const id = place(s, "terra:furnace");
    add(s, { "copper-ore": 1 });
    fuel(s, id, "charcoal", 3);
    queue(s, id, "smelt-copper");
    advance(s, 12);
    expect(output(s, id, "copper-ingot")).toBe(1);
    expect(s.stations.view(id)!.state.burnLeft).toBeCloseTo(300);
    expect(s.stations.view(id)!.state.temperature).toBe(650);
  });
  it("bounds pooled station effects and disposes all effect resources", async () => {
    const s = await setup(),
      scene = new Scene();
    place(s, "terra:workbench", 5);
    const id = place(s, "terra:furnace");
    add(s, { "copper-ore": 1 });
    fuel(s, id, "charcoal");
    queue(s, id, "smelt-copper");
    advance(s, 1);
    const effects = new StationEffects(s, scene, {
      playCombat: vi.fn(),
    } as unknown as AnimalAudio);
    effects.update(0.5, 1, new Vector3());
    expect(s.stations.metrics.particles).toBeLessThanOrEqual(96);
    expect(scene.children).toHaveLength(3);
    effects.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
