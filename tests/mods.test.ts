import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import exampleText from "../public/mods/explorers-pack/mod.json?raw";
import rules from "../src/mods/plugins/example-rules";
import {
  captureCatalog,
  commitCatalog,
  validateCatalog,
} from "../src/mods/ModCatalog";
import {
  fingerprint,
  installMods,
  loadModPacks,
  orderMods,
  prepareMods,
} from "../src/mods/ModLoader";
import { modHooks, ModHooks } from "../src/mods/ModHooks";
import { modSession, ModSession } from "../src/mods/ModSession";
import type { LoadedMod, ModAPI, ModManifest } from "../src/mods/ModTypes";
import { ITEMS, itemRegistry } from "../src/items/ItemRegistry";
import { recipeRegistry } from "../src/crafting/RecipeRegistry";
import { weaponRegistry } from "../src/combat/WeaponRegistry";
import { animalRegistry } from "../src/wildlife/AnimalRegistry";
import { weatherDefinitions } from "../src/weather/WeatherState";
import {
  IndexedDBMutationRepository,
  WorldMutationStore,
  readSave,
} from "../src/persistence/WorldMutationStore";
import { InventoryService } from "../src/inventory/InventoryService";
import { CraftingService } from "../src/crafting/CraftingService";
import { DamageSystem } from "../src/combat/DamageSystem";
import type { DamageEvent } from "../src/combat/CombatTypes";
import type { AnimalWorld } from "../src/wildlife/AnimalWorld";
import type { Environment } from "../src/survival/SurvivalService";
import { applyResourceHit } from "../src/resources/HarvestingRules";

const baseline = captureCatalog();
const pack = JSON.parse(exampleText) as ModManifest;
const loaded = (
  manifest: ModManifest,
  setup?: LoadedMod["setup"],
): LoadedMod => ({
  manifest: structuredClone(manifest),
  fingerprint: manifest.id + "-hash",
  source: "fixture",
  setup,
});
const simple = (
  id: string,
  dependencies?: Record<string, string>,
): ModManifest => ({
  apiVersion: 1,
  id,
  version: "1.0.0",
  name: id,
  ...(dependencies ? { dependencies } : {}),
});
const environment: Environment = {
  temperature: 15,
  heat: 0,
  sheltered: false,
  inWater: false,
  moving: false,
  sprinting: false,
  position: [0, 0, 0],
};
const event: DamageEvent = {
  attackId: "a1",
  attackerId: "wolf",
  targetId: "player",
  weaponId: "bite",
  damageType: "piercing",
  baseDamage: 20,
  location: "torso",
  position: [0, 0, 0],
  sourcePosition: [1, 0, 0],
  tick: 1,
  projectile: false,
  knockback: 0,
};
const stores: WorldMutationStore[] = [];
afterEach(async () => {
  for (const store of stores.splice(0)) {
    await store.flush();
    store.dispose();
  }
  commitCatalog(baseline);
  modHooks.clear();
  modSession.configure([]);
  vi.restoreAllMocks();
});
async function world(seed = "mod-world") {
  const repository = await IndexedDBMutationRepository.open(
    `mods-${crypto.randomUUID()}`,
  );
  const store = new WorldMutationStore(repository);
  stores.push(store);
  await store.loadSeed(seed);
  return { repository, store };
}

describe("mod packs and extension API", () => {
  it("validates vanilla and loads the example through HTTP in dependency order", async () => {
    validateCatalog(baseline);
    const fetcher = vi.fn(
      async (url: RequestInfo | URL) =>
        new Response(
          JSON.stringify(
            String(url).endsWith("mods.json")
              ? { version: 1, enabled: ["./explorers-pack/mod.json"] }
              : pack,
          ),
        ),
    );
    const mods = await loadModPacks({
      indexUrl: "http://localhost/mods/mods.json",
      fetch: fetcher as typeof fetch,
    });
    expect(mods[0].manifest.id).toBe(pack.id);
    expect(mods[0].fingerprint).toHaveLength(64);
    installMods(prepareMods(mods));
    expect(ITEMS["explorers-pack:trail-ration"].name).toBe("Trail Ration");
    expect(Object.hasOwn(ITEMS, "explorers-pack:heavy-club")).toBe(true);
    expect(itemRegistry.get("explorers-pack:heavy-club")).toBe(
      ITEMS["explorers-pack:heavy-club"],
    );
    expect(recipeRegistry.get("fiber-rope")?.craftTime).toBe(1);
    expect(animalRegistry.get("wolf")?.damage).toBe(10);
    expect(weatherDefinitions["Light Rain"].wind).toBe(4);
  });
  it("orders dependencies and rejects missing versions, cycles and duplicates", () => {
    const a = loaded(simple("a")),
      b = loaded(simple("b", { a: "1.0.0" }));
    expect(orderMods([b, a]).map((m) => m.manifest.id)).toEqual(["a", "b"]);
    expect(() => orderMods([b])).toThrow("needs a@1.0.0");
    expect(() => orderMods([a, loaded(simple("b", { a: "2.0.0" }))])).toThrow(
      "needs a@2.0.0",
    );
    expect(() => orderMods([loaded(simple("a", { b: "1.0.0" })), b])).toThrow(
      "cycle",
    );
    expect(() => orderMods([a, a])).toThrow("Duplicate");
  });
  it("rejects malformed API versions, namespaces, prototype keys and unknown fields", () => {
    expect(() =>
      prepareMods([loaded({ ...pack, apiVersion: 99 } as never)]),
    ).toThrow("Invalid manifest");
    const wrong = structuredClone(pack);
    wrong.content!.items!.add![0].id = "wood";
    expect(() => prepareMods([loaded(wrong)])).toThrow("must use");
    expect(() =>
      prepareMods([
        loaded({
          ...simple("evil"),
          content: JSON.parse(
            '{"items":{"patch":{"wood":{"__proto__":{"polluted":true}}}}}',
          ),
        }),
      ]),
    ).toThrow("Forbidden key");
    expect(() =>
      prepareMods([
        loaded(simple("typo"), (api) =>
          api.items.patch("wood", { maxStak: 10 } as never),
        ),
      ]),
    ).toThrow("Invalid item");
    expect(() =>
      prepareMods([
        loaded(simple("typo"), (api) =>
          api.items.patch("wood", { name: "<img src=x>" }),
        ),
      ]),
    ).toThrow("Invalid item");
  });
  it("rolls back the entire staged transaction for invalid references or setup exceptions", () => {
    const bad = structuredClone(pack);
    bad.content!.recipes!.add![0].ingredients[0].itemId = "missing";
    expect(() => prepareMods([loaded(bad)])).toThrow("unknown item");
    expect(ITEMS["explorers-pack:trail-ration"]).toBeUndefined();
    expect(recipeRegistry.get("fiber-rope")?.craftTime).toBe(2);
    expect(() =>
      prepareMods([
        loaded(simple("broken"), (api) => {
          api.items.patch("wood", { name: "Changed" });
          throw new Error("boom");
        }),
      ]),
    ).toThrow("boom");
    expect(ITEMS.wood.name).toBe("Wood");
    expect(modSession.profile()).toEqual([]);
  });
  it("deep merges nested fields, reports override conflicts and closes registration after startup", () => {
    let escaped: ModAPI | undefined;
    const prepared = prepareMods([
      loaded(simple("first"), (api) => {
        escaped = api;
        api.items.patch("stone-axe", { damage: { tree: 50 } });
      }),
      loaded(simple("second"), (api) =>
        api.items.patch("stone-axe", { damage: { tree: 60 } }),
      ),
    ]);
    expect(prepared.conflicts).toHaveLength(1);
    expect(prepared.catalog.items["stone-axe"].damage).toEqual({
      tree: 60,
      rock: 8,
      bush: 30,
    });
    expect(() => escaped!.items.patch("wood", { weight: 2 })).toThrow(
      "only available during setup",
    );
    const copy = escaped!.items.get("wood")! as { name: string };
    copy.name = "Mutation";
    expect(prepared.catalog.items.wood.name).toBe("Wood");
    installMods(prepared);
    expect(Object.isFrozen(ITEMS["stone-axe"].damage)).toBe(true);
    expect(() => {
      (ITEMS as Record<string, unknown>).wood = {};
    }).toThrow();
  });
  it("crafts new namespaced food and weapons using existing reservations/inventory", () => {
    installMods(prepareMods([loaded(pack)]));
    const inventory = new InventoryService();
    inventory.add("berries", 3);
    inventory.add("edible-greens", 2);
    inventory.add("wood", 12);
    inventory.add("fiber-rope", 1);
    let now = 0;
    const crafting = new CraftingService(inventory, () => now);
    expect(crafting.enqueue("explorers-pack:trail-ration", 1).ok).toBe(true);
    now = 3000;
    crafting.update();
    expect(inventory.count("explorers-pack:trail-ration")).toBe(2);
    expect(inventory.count("berries")).toBe(0);
    expect(crafting.enqueue("explorers-pack:heavy-club", 1).ok).toBe(true);
    now = 7000;
    crafting.update();
    const club = inventory.slots.find(
      (a) => a?.itemId === "explorers-pack:heavy-club",
    )!;
    expect(club.durability).toBe(100);
    expect(weaponRegistry.get(club.itemId)?.damage).toBe(28);
    expect(
      applyResourceHit(
        { id: "r2:m:0,0:tree:1", kind: "tree", chunkX: 0, chunkZ: 0 },
        undefined,
        ITEMS[club.itemId],
      )?.damage,
    ).toBe(18);
  });
  it("consumes modded food through normal survival logic and persists it", async () => {
    installMods(prepareMods([loaded(pack)]));
    const { store } = await world();
    store.inventory.add("explorers-pack:trail-ration", 2);
    store.survival.stats.hunger = 50;
    store.survival.stats.thirst = 50;
    expect(store.survival.use(0)).toBe(true);
    store.survival.step(1, environment);
    expect(store.inventory.count("explorers-pack:trail-ration")).toBe(1);
    expect(store.survival.stats.hunger).toBeCloseTo(75 - 100 / 1800, 4);
    expect(store.survival.stats.thirst).toBeGreaterThan(54);
    await store.flush();
    await store.loadSeed("other");
    await store.loadSeed("mod-world");
    expect(store.inventory.count("explorers-pack:trail-ration")).toBe(1);
  });
  it("executes bundled plugin hooks inside existing damage and survival systems", async () => {
    const { setup, ...manifest } = rules;
    installMods(prepareMods([loaded(manifest, setup)]));
    const { store } = await world();
    const damage = new DamageSystem(store, {
      active: new Map(),
    } as AnimalWorld);
    expect(damage.apply(event).damage).toBe(18);
    expect(store.survival.stats.health).toBe(82);
    store.survival.step(0.1, { ...environment, heat: 2 });
    expect(store.survival.heat).toBe(3);
    expect(ITEMS.torch.name).toBe("Explorer Torch");
    expect(modSession.get("example-rules")).toEqual({ visits: 1 });
    await store.flush();
    await store.loadSeed("other");
    expect(modSession.get("example-rules")).toEqual({ visits: 1 });
    await store.loadSeed("mod-world");
    expect(modSession.get("example-rules")).toEqual({ visits: 2 });
  });
  it("isolates failing/invalid hooks without leaking mutation or flooding logs", () => {
    const hooks = new ModHooks(),
      log = vi.spyOn(console, "error").mockImplementation(() => {});
    hooks.on("environment", "bad", (e) => {
      (e as Environment).temperature = NaN;
      return e as Environment;
    });
    hooks.on("environment", "good", (e) => ({ ...e, heat: 2 }));
    expect(hooks.environment(environment).heat).toBe(2);
    expect(environment.temperature).toBe(15);
    hooks.environment(environment);
    expect(log).toHaveBeenCalledTimes(1);
    hooks.on("damage", "bad", () => Infinity);
    hooks.on("damage", "good", (n) => n / 2);
    expect(hooks.damage(20, event)).toBe(10);
    expect(hooks.damage(20, event)).toBe(10);
    expect(log).toHaveBeenCalledTimes(2);
  });
  it("refuses a missing/changed profile before sanitizing items and leaves IndexedDB intact", async () => {
    installMods(prepareMods([loaded(pack)]));
    const { store, repository } = await world();
    store.inventory.add("explorers-pack:trail-ration", 7);
    await store.flush();
    const original = await repository.load("mod-world");
    expect((original as { mods: unknown }).mods).toBeDefined();
    modSession.configure([]);
    commitCatalog(baseline);
    expect(() => readSave(original, "mod-world")).toThrow(
      "different mod profile",
    );
    expect(await repository.load("mod-world")).toEqual(original);
    modSession.configure([
      { id: pack.id, version: pack.version, fingerprint: "changed-content" },
    ]);
    expect(() => readSave(original, "mod-world")).toThrow(
      "different mod profile",
    );
  });
  it("migrates vanilla saves safely and requires a new seed when enabling mods", async () => {
    const { store } = await world("legacy");
    store.inventory.add("wood", 17);
    const raw = { ...store.snapshot(), version: 9, mods: undefined };
    expect(readSave(raw, "legacy").data.inventory.slots[0]?.quantity).toBe(17);
    expect(readSave(raw, "legacy").migrated).toBe(true);
    installMods(prepareMods([loaded(pack)]));
    expect(() => readSave(raw, "legacy")).toThrow("without mods");
    expect(readSave(undefined, "fresh").data.mods?.profile[0].id).toBe(pack.id);
  });
  it("bounds state and rejects prototype pollution/non-JSON without mutating it", () => {
    const session = new ModSession();
    session.configure([{ id: "state", version: "1.0.0", fingerprint: "hash" }]);
    const owner = {},
      state = {};
    session.bind(owner, state, () => {});
    session.set("state", { count: 2 });
    const copy = session.get("state") as { count: number };
    copy.count = 3;
    expect(session.get("state")).toEqual({ count: 2 });
    expect(() =>
      session.set("state", JSON.parse('{"constructor":{}}')),
    ).toThrow("Forbidden");
    expect(() => session.set("state", { value: NaN })).toThrow("JSON");
    expect(() => session.set("state", "x".repeat(65536))).toThrow("64 KiB");
    expect(session.get("state")).toEqual({ count: 2 });
    session.unbind(owner);
    expect(() => session.get("state")).toThrow("only after");
  });
  it("fingerprints definitions canonically and detects edits", async () => {
    expect(await fingerprint({ b: 2, a: 1 })).toBe(
      await fingerprint({ a: 1, b: 2 }),
    );
    expect(await fingerprint(pack)).not.toBe(
      await fingerprint({ ...pack, version: "1.0.1" }),
    );
  });
  it("rejects remote/traversing pack URLs and malformed indexes with actionable errors", async () => {
    for (const path of [
      "https://other.invalid/mod.json",
      "../outside.json",
      "./foo/%2fbar.json",
    ]) {
      const fetcher = vi.fn(
        async () =>
          new Response(JSON.stringify({ version: 1, enabled: [path] })),
      );
      await expect(
        loadModPacks({
          indexUrl: "http://localhost/mods/mods.json",
          fetch: fetcher as typeof fetch,
        }),
      ).rejects.toThrow("inside the mods directory");
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
    await expect(
      loadModPacks({
        indexUrl: "http://localhost/mods/mods.json",
        fetch: vi.fn(async () => new Response("<html>")) as typeof fetch,
      }),
    ).rejects.toThrow("Invalid JSON");
    await expect(
      loadModPacks({
        indexUrl: "http://localhost/mods/mods.json",
        fetch: vi.fn(
          async () => new Response("", { status: 404 }),
        ) as typeof fetch,
      }),
    ).rejects.toThrow("HTTP 404");
  });
  it("loads only explicitly selected bundled plugins and fingerprints source", async () => {
    const load = vi.fn(async () => ({ default: rules })),
      source = vi.fn(async () => "fixture plugin source");
    const request = (plugins: string[]) =>
      vi.fn(
        async () =>
          new Response(JSON.stringify({ version: 1, enabled: [], plugins })),
      ) as typeof fetch;
    expect(
      await loadModPacks({
        indexUrl: "http://localhost/mods/mods.json",
        fetch: request([]),
        plugins: { rules: { load, source } },
      }),
    ).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    const mods = await loadModPacks({
      indexUrl: "http://localhost/mods/mods.json",
      fetch: request(["rules"]),
      plugins: { rules: { load, source } },
    });
    expect(mods[0].setup).toBe(rules.setup);
    expect(mods[0].fingerprint).toHaveLength(64);
    await expect(
      loadModPacks({
        indexUrl: "http://localhost/mods/mods.json",
        fetch: request(["missing"]),
      }),
    ).rejects.toThrow("not bundled");
  });
});
