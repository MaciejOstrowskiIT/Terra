import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import {
  ProgressionService,
  emptyProgression,
  skillLevel,
  XP_THRESHOLDS,
} from "../src/progression/ProgressionService";
import {
  skillRegistry,
  perkRegistry,
  validateProgressionDefinitions,
} from "../src/progression/ProgressionRegistry";
import {
  applyAttributes,
  deriveAttributes,
} from "../src/progression/CharacterAttributes";
import { resourceXP, craftXP } from "../src/progression/ProgressionGameplay";
import { InventoryService, makeItem } from "../src/inventory/InventoryService";
import { PlayerStats } from "../src/player/PlayerStats";
import { CraftingService } from "../src/crafting/CraftingService";
import { recipeRegistry } from "../src/crafting/RecipeRegistry";
import { captureCatalog, commitCatalog } from "../src/mods/ModCatalog";
import { prepareMods, installMods } from "../src/mods/ModLoader";
import { modSession } from "../src/mods/ModSession";
import {
  WorldMutationStore,
  IndexedDBMutationRepository,
  readSave,
  SAVE_VERSION,
} from "../src/persistence/WorldMutationStore";
import { applyResourceHit } from "../src/resources/HarvestingRules";
import { resourceId } from "../src/resources/ResourceIdentity";
import { ITEMS } from "../src/items/ItemRegistry";
import { defaultConfig } from "../src/world/types";
import { generationMetadata } from "../src/world/GenerationMetadata";
import { ArmorSystem } from "../src/combat/ArmorSystem";
import { actionSchema } from "../src/network/Protocol";
const baseline = captureCatalog();
afterEach(() => {
  commitCatalog(baseline);
  modSession.configure([]);
});
const trained = (levels: Record<string, number>) => {
  const p = new ProgressionService(),
    state = emptyProgression();
  for (const [id, level] of Object.entries(levels))
    state.xp[`terra:${id}`] = XP_THRESHOLDS[level - 1];
  p.restore(state);
  return p;
};
describe("progression domain", () => {
  it("registers all 15 disciplines and nonlinear thresholds through 100", () => {
    expect(skillRegistry.all()).toHaveLength(15);
    expect(skillLevel(0)).toBe(1);
    expect(skillLevel(XP_THRESHOLDS[99])).toBe(100);
    for (let i = 1; i < 100; i++) {
      expect(XP_THRESHOLDS[i]).toBeGreaterThan(XP_THRESHOLDS[i - 1]);
      expect(skillLevel(XP_THRESHOLDS[i] - 1)).toBe(i);
    }
    expect(XP_THRESHOLDS[80] - XP_THRESHOLDS[79]).toBeGreaterThan(
      XP_THRESHOLDS[2] - XP_THRESHOLDS[1],
    );
  });
  it("awards actual action XP, caps level, and bounds event/receipt memory", () => {
    const p = new ProgressionService();
    for (let i = 0; i < 400; i++) p.award("mining", 10, `ore:${i}`, i * 61);
    expect(p.xpOf("terra:mining")).toBe(4000);
    expect(p.events).toHaveLength(64);
    expect(p.snapshot().receipts).toHaveLength(256);
    const full = trained(
      Object.fromEntries(skillRegistry.all().map((d) => [d.id.slice(6), 100])),
    );
    expect(full.level).toBe(50);
    expect(full.points).toBe(49);
    expect(full.award("mining", 100, "full", 0)).toBe(0);
  });
  it("rejects invalid awards and duplicate sources, including after reload", () => {
    const p = new ProgressionService();
    expect(p.award("woodcutting", 25, "tree:80", 1)).toBe(25);
    expect(p.award("woodcutting", 25, "tree:80", 2)).toBe(0);
    const restored = new ProgressionService();
    restored.restore(p.snapshot());
    expect(restored.award("woodcutting", 25, "tree:80", 3)).toBe(0);
    for (const value of [NaN, Infinity, -1, 0, 1001])
      expect(p.award("mining", value, "bad", 0)).toBe(0);
    expect(p.award("unknown", 5, "bad", 0)).toBe(0);
  });
  it("persists rate limits and cannot reset them by moving time backwards", () => {
    const p = new ProgressionService();
    p.award("mining", 1000, "a", 100);
    expect(p.award("mining", 1000, "b", 100)).toBe(200);
    const restored = new ProgressionService();
    restored.restore(p.snapshot());
    expect(restored.award("mining", 50, "c", 0)).toBe(0);
    expect(restored.award("mining", 50, "d", 159)).toBe(0);
    expect(restored.award("mining", 50, "e", 160)).toBe(50);
  });
  it("awards one character point per three gained skill levels and enforces all perk locks", () => {
    const p = trained({ woodcutting: 4 });
    expect(p.level).toBe(2);
    expect(p.points).toBe(1);
    expect(p.unlock("terra:prospector").ok).toBe(false);
    expect(p.unlock("unknown").ok).toBe(false);
    expect(p.unlock("terra:woodsman").ok).toBe(true);
    expect(p.points).toBe(0);
    expect(p.unlock("terra:woodsman").ok).toBe(false);
    const rich = trained({ woodcutting: 20, mining: 20 });
    expect(rich.unlock("terra:prospector").ok).toBe(false);
    expect(rich.unlock("terra:woodsman").ok).toBe(true);
    expect(rich.unlock("terra:woodsman").ok).toBe(true);
    expect(rich.unlock("terra:prospector").ok).toBe(true);
    rich.unlock("terra:woodsman");
    expect(rich.unlock("terra:woodsman").error).toMatch(/Maximum/);
    const restored = new ProgressionService();
    restored.restore(rich.snapshot());
    expect(restored.snapshot().perks).toEqual(rich.snapshot().perks);
    expect(restored.points).toBe(rich.points);
  });
  it("sanitizes malformed saves without granting unearned perk ranks", () => {
    const p = new ProgressionService();
    p.restore({
      version: 1,
      xp: { "terra:mining": Infinity, "terra:swords": -1 },
      perks: { "terra:woodsman": 3 },
      receipts: [null],
      budgets: { bad: { start: NaN, xp: 1 } },
    });
    expect(p.level).toBe(1);
    expect(p.rank("terra:woodsman")).toBe(0);
    expect(p.snapshot().receipts).toEqual([]);
    p.restore(undefined);
    expect(p.snapshot()).toEqual(emptyProgression());
  });
  it("keeps skill damage scoped to the equipped weapon and never compounds attributes or heals on equip", () => {
    const p = trained({
      swords: 15,
      defense: 10,
      endurance: 10,
      crafting: 10,
      swimming: 10,
    });
    const inventory = new InventoryService(),
      state = inventory.snapshot();
    state.slots[30] = makeItem(state, "iron-sword", 1);
    state.slots[31] = makeItem(state, "stone-axe", 1);
    inventory.restore(state);
    const sword = deriveAttributes(p, inventory, 0),
      axe = deriveAttributes(p, inventory, 1);
    expect(sword.damage).toBeGreaterThan(axe.damage);
    expect(sword.health).toBeGreaterThan(100);
    expect(sword.oxygen).toBeGreaterThan(100);
    const stats = new PlayerStats();
    stats.health = 40;
    for (let i = 0; i < 20; i++) applyAttributes(stats, sword);
    expect(stats.config.maxHealth).toBe(sword.health);
    expect(stats.health).toBe(40);
    expect(stats.movementMultiplier).toBe(sword.movement);
  });
  it("stacks validated equipment, skills and perks while preserving location-specific armor", () => {
    const c = captureCatalog();
    c.items["stone-axe"].attributes = { health: 5, stamina: 5 };
    commitCatalog(c);
    const p = trained({ woodcutting: 10, defense: 10 }),
      inventory = new InventoryService(),
      state = inventory.snapshot();
    state.slots[30] = makeItem(state, "stone-axe", 1);
    inventory.restore(state);
    p.unlock("terra:woodsman");
    const a = deriveAttributes(p, inventory, 0);
    expect(a.health).toBeCloseTo(106.8);
    expect(a.harvesting).toBeGreaterThan(1.04);
    const stats = new PlayerStats();
    applyAttributes(stats, a);
    const armor = new ArmorSystem({
      inventory,
      survival: { stats },
    } as ConstructorParameters<typeof ArmorSystem>[0]);
    expect(armor.mitigation("torso", "piercing")).toBeCloseTo(a.armor);
    expect(
      inventory.atomic((d) => {
        d.slots[30] = null;
        return true;
      }).ok,
    ).toBe(true);
    expect(deriveAttributes(p, inventory, 0).health).toBeCloseTo(101.8);
  });
  it("credits distance independently of tick rate and rejects idle, wall movement, falling and teleports", () => {
    const run = (hz: number) => {
      const p = new ProgressionService();
      for (let i = 0; i < hz * 20; i++)
        p.travel(5 / hz, true, false, 1 / hz, i / hz);
      return p;
    };
    const a = run(30),
      b = run(60);
    expect(a.xpOf("terra:swimming")).toBe(48);
    expect(b.xpOf("terra:swimming")).toBe(48);
    for (const distance of [0, NaN, 1000])
      a.travel(distance, false, true, 1 / 30, 60);
    a.travel(1, false, false, 0.2, 60);
    expect(a.xpOf("terra:endurance")).toBe(0);
  });
  it("blocks repeated demolition/rebuild XP in the same area", () => {
    const p = new ProgressionService();
    p.built([1, 2, 3], "b1", 0);
    p.built([1, 2, 3], "b2", 10);
    expect(p.xpOf("terra:building")).toBe(25);
    const restored = new ProgressionService();
    restored.restore(p.snapshot());
    restored.built([1, 2, 3], "b3", 599);
    expect(restored.xpOf("terra:building")).toBe(25);
    restored.built([1, 2, 3], "b4", 600);
    expect(restored.xpOf("terra:building")).toBe(50);
  });
  it("cannot submit forged XP, levels, perks or attributes through the network schema", () => {
    for (const command of [
      { type: "xp", amount: 1e9 },
      { type: "unlockPerk", perk: "terra:woodsman", rank: 3 },
      { type: "craft", recipe: "fiber-rope", quantity: 1, xp: 900 },
    ])
      expect(actionSchema.safeParse({ seq: 1, command }).success).toBe(false);
    expect(
      actionSchema.safeParse({
        seq: 1,
        command: { type: "unlockPerk", perk: "terra:woodsman" },
      }).success,
    ).toBe(true);
  });
  it("awards crafting only once after consumption, persists accelerated jobs, and gives none on cancel", () => {
    const p = new ProgressionService(),
      inv = new InventoryService();
    inv.add("fiber", 50);
    let clock = 0;
    const crafting = new CraftingService(inv, () => clock);
    crafting.speed = () => 1.5;
    crafting.onCommitted = (j, r) => craftXP(p, j, r, "hand", clock / 1000);
    expect(crafting.enqueue("fiber-rope", 2).ok).toBe(true);
    const job = crafting.jobs[0];
    expect(job.finishAt).toBeCloseTo(
      (recipeRegistry.get("fiber-rope")!.craftTime * 2000) / 1.5,
    );
    const restored = new CraftingService(inv, () => clock);
    restored.restore(crafting.snapshot());
    expect(restored.jobs).toHaveLength(1);
    crafting.cancel(job.id);
    expect(p.xpOf("terra:crafting")).toBe(0);
    crafting.enqueue("fiber-rope", 1);
    clock = crafting.jobs[0].finishAt;
    crafting.update();
    const xp = p.xpOf("terra:crafting");
    expect(xp).toBeGreaterThan(0);
    crafting.update();
    expect(p.xpOf("terra:crafting")).toBe(xp);
    expect(inv.count("fiber-rope")).toBe(1);
  });
  it("credits finite resource damage only after a real mutation advances", () => {
    const p = new ProgressionService(),
      first = applyResourceHit(
        { id: "test", kind: "tree", chunkX: 0, chunkZ: 0 },
        undefined,
        ITEMS["stone-axe"],
      )!;
    resourceXP(p, undefined, first.mutation, 0);
    const xp = p.xpOf("terra:woodcutting");
    expect(xp).toBeGreaterThan(0);
    resourceXP(p, first.mutation, first.mutation, 1);
    expect(p.xpOf("terra:woodcutting")).toBe(xp);
  });
  it("extends the existing mod API with data-driven skills, prerequisite perks and XP modifiers", () => {
    const prepared = prepareMods(
      [
        {
          manifest: {
            apiVersion: 1,
            id: "learning",
            version: "1.0.0",
            name: "Learning",
            content: {
              skills: {
                add: [
                  {
                    id: "learning:lumber",
                    name: "Lumber lore",
                    description: "Learn from trees",
                    activities: ["woodcutting"],
                    xpScale: 1,
                    bonuses: { harvesting: 0.001 },
                  },
                ],
              },
              progressionModifiers: {
                add: [
                  {
                    id: "learning:xp",
                    skill: "learning:lumber",
                    xpMultiplier: 2,
                    bonuses: {},
                  },
                ],
              },
            },
          },
          fingerprint: "example",
          source: "test",
        },
      ],
      baseline,
    );
    installMods(prepared);
    const p = new ProgressionService();
    p.award("woodcutting", 10, "tree", 0);
    expect(p.xpOf("learning:lumber")).toBe(20);
    expect(p.xpOf("terra:woodcutting")).toBe(10);
    expect(() =>
      validateProgressionDefinitions(
        skillRegistry.all(),
        [
          {
            ...perkRegistry.all()[0],
            prerequisites: [{ id: "terra:woodsman", rank: 1 }],
          },
        ],
        [],
      ),
    ).toThrow(/Cyclic/);
    const invalid = structuredClone(prepared.catalog);
    invalid.progressionModifiers["learning:xp"].xpMultiplier = Infinity;
    expect(() => prepareMods([], invalid)).toThrow();
  });
});
describe("character persistence", () => {
  it("retains increased health/oxygen through survival updates and reload without free healing", async () => {
    const repository = await IndexedDBMutationRepository.open(
        `stage18-vitals-${crypto.randomUUID()}`,
      ),
      store = new WorldMutationStore(repository, 100000);
    await store.loadSeed("vitals");
    store.progression.restore(
      trained({ defense: 60, swimming: 30 }).snapshot(),
    );
    store.refreshAttributes();
    const stats = store.survival.stats;
    stats.health = 110;
    stats.oxygen = 110;
    store.survival.step(1, {
      position: [0, 0, 0],
      temperature: 20,
      heat: 0,
      sheltered: true,
      inWater: false,
      moving: false,
      sprinting: false,
    });
    expect(stats.health).toBeGreaterThanOrEqual(110);
    expect(stats.health).toBeLessThanOrEqual(stats.config.maxHealth);
    expect(stats.oxygen).toBe(stats.maxOxygen);
    store.survival.onChange(true);
    await store.flush();
    const hp = stats.health;
    await store.loadSeed("vitals");
    expect(stats.health).toBe(hp);
    expect(stats.oxygen).toBe(stats.maxOxygen);
    await store.flush();
    store.dispose();
  });
  it("migrates existing worlds without altering inventory, seeds or save versions", () => {
    const raw = {
      version: SAVE_VERSION,
      seed: "old",
      inventory: new InventoryService().snapshot(),
      mutations: [],
      generation: generationMetadata(defaultConfig),
    };
    const save = readSave(raw, "old");
    expect(save.incompatible).toBe(false);
    expect(save.data.version).toBe(SAVE_VERSION);
    expect(save.data.inventory).toEqual(raw.inventory);
    const p = new ProgressionService();
    p.restore(save.data.progression);
    expect(p.level).toBe(1);
  });
  it("commits inventory, depleted resources and XP in the same IndexedDB record; reload and seed isolation retain consistency", async () => {
    const repository = await IndexedDBMutationRepository.open(
        `stage18-${crypto.randomUUID()}`,
      ),
      store = new WorldMutationStore(repository, 100000);
    await store.loadSeed("progression", {
      ...defaultConfig,
      generatorVersion: 1,
    });
    const address = {
      id: resourceId("progression", "tree", 0, 0, 0),
      kind: "tree" as const,
      chunkX: 0,
      chunkZ: 0,
    };
    const hit = applyResourceHit(address, undefined, ITEMS["hands"])!;
    expect(store.commitHit(hit.mutation, hit.material, hit.reward)).toBe(true);
    const xp = store.progression.xpOf("terra:woodcutting");
    expect(store.commitHit(hit.mutation, hit.material, hit.reward)).toBe(false);
    await store.flush();
    const saved = (await repository.load("progression")) as ReturnType<
      WorldMutationStore["snapshot"]
    >;
    expect(saved.progression!.xp["terra:woodcutting"]).toBe(xp);
    expect(saved.inventory.slots.some((a) => a?.itemId === "wood")).toBe(true);
    await store.loadSeed("another");
    expect(store.progression.xpOf("terra:woodcutting")).toBe(0);
    await store.loadSeed("progression");
    expect(store.progression.xpOf("terra:woodcutting")).toBe(xp);
    await store.flush();
    store.dispose();
  });
});
