import { describe, it, expect, afterEach } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { RiverHydrology } from "../src/world/RiverHydrology";
import { riverSurface } from "../src/world/RiverSurface";
import { RegionalHydrology } from "../src/world/RegionalHydrology";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { ContinentalGenerator } from "../src/world/ContinentalGenerator";
import { defaultConfig } from "../src/world/types";
import type { MacroTerrain } from "../src/world/MacroTerrain";
import {
  generationMetadata,
  readGenerationMetadata,
  applyGenerationMetadata,
} from "../src/world/GenerationMetadata";
import {
  WaterVolumeSystem,
  type WaterSample,
} from "../src/water/WaterVolumeSystem";
import {
  PlayerController,
  type MovementInput,
} from "../src/player/PlayerController";
import {
  PhysicsWorld,
  FIXED_DT,
  groups,
  Layers,
} from "../src/physics/PhysicsWorld";
import {
  InventoryService,
  addToDraft,
} from "../src/inventory/InventoryService";
import { BuildingService } from "../src/building/BuildingService";
import { CraftingService } from "../src/crafting/CraftingService";
import {
  SurvivalService,
  type Environment,
} from "../src/survival/SurvivalService";
import { COOKING_RECIPES } from "../src/survival/CookingRecipes";
import { CONSUMABLES } from "../src/survival/ConsumableEffects";
import { FishingService, fishWeight } from "../src/fishing/FishingService";
import {
  fishRegistry,
  baitRegistry,
  rodRegistry,
} from "../src/fishing/FishingRegistry";
import { castFishing } from "../src/fishing/FishingWorld";
import {
  captureCatalog,
  validateCatalog,
  commitCatalog,
} from "../src/mods/ModCatalog";
import { prepareMods, installMods } from "../src/mods/ModLoader";
import { modSession } from "../src/mods/ModSession";
import { readSave } from "../src/persistence/WorldMutationStore";
import { riverSettings } from "../src/water/WaterDefinitions";
import fishingExample from "../public/mods/fishing-example/mod.json?raw";
const config = {
  ...defaultConfig,
  seed: "river-v3-tests",
  waterVersion: 3 as const,
  vegetationDensity: 0,
};
const base = {
  config,
  height: (x: number, z: number) => 100 - x * 0.06 + Math.sin(z * 0.001) * 2,
  climate: () => ({ temperature: 0.5, moisture: 0.6 }),
} as unknown as MacroTerrain;
const hydro = () => new RiverHydrology(base, config);
const edge = hydro().feature(0, 0).river!;
const idle: MovementInput = {
  x: 0,
  z: 0,
  sprint: false,
  crouch: false,
  jump: false,
};
const clean: (() => void)[] = [];
afterEach(() => {
  while (clean.length) clean.pop()!();
});
function wet(x: number, y: number, z: number): WaterSample {
  return {
    isInside: y <= 2 && y >= -3,
    surfaceHeight: 2,
    bottomHeight: -3,
    depth: 5,
    flowVelocity: { x: 0, y: 0, z: 0 },
    waterType: "river",
    id: "test",
  };
}
async function swimmer(flow = 0, support = true) {
  const physics = await PhysicsWorld.create();
  physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(100, 0.1, 100)
      .setTranslation(0, -3.1, 0)
      .setCollisionGroups(groups(Layers.terrain)),
  );
  const p = new PlayerController(physics, { hasSupport: () => support }),
    water = new WaterVolumeSystem(() => new TerrainGenerator(config));
  water.query = (x, y, z) => ({
    ...wet(x, y, z),
    flowVelocity: { x: flow, y: 0, z: 0 },
  });
  p.swimming.water = water;
  p.teleport(0, 0.5, 0);
  const run = (n: number, input = idle, dt = FIXED_DT, pitch = 0) => {
    for (let i = 0; i < n; i++)
      physics.advance(
        dt,
        (t) => p.step(t, input, 0, pitch),
        () => p.afterStep(),
      );
  };
  clean.push(() => {
    p.dispose();
    physics.dispose();
  });
  return { physics, p, water, run };
}
function survival() {
  const inventory = new InventoryService(),
    buildings = new BuildingService(inventory),
    crafting = new CraftingService(inventory, () => 0),
    s = new SurvivalService(inventory, buildings, crafting);
  return { inventory, buildings, crafting, s };
}
const env: Environment = {
  temperature: 18,
  sheltered: false,
  heat: 0,
  inWater: true,
  moving: false,
  sprinting: false,
  position: [0, 0, 0],
  headSubmerged: true,
};
function fisher() {
  const inventory = new InventoryService();
  inventory.atomic(
    (d) =>
      addToDraft(d, "fishing-rod", 1, [30]) === 0 &&
      addToDraft(d, "fishing-line", 10) === 0 &&
      addToDraft(d, "fishing-bait", 10) === 0,
  );
  const state = { castSequence: 0, catches: 0 },
    service = new FishingService(
      inventory,
      () => state,
      () => config.seed,
    ),
    e = { water: wet(0, 1, 0), temperature: 14, hour: 6, rain: 0.4 };
  const start = () => {
    expect(service.start("fishing-rod", inventory.get(30)!.uid)).toBe(true);
    service.step(1.5, true);
    expect(service.cast(e)).toBe(true);
  };
  return { inventory, state, service, e, start };
}
describe("versioned river v3", () => {
  it("clips finite vertices at the boundary between a river and unbounded dry cells", () => {
    const g = {
      config,
      waterPoint: (x: number, z: number) => ({
        level: 2,
        height: 0,
        shore: x > 64 ? Infinity : -1,
        flowX: 1,
        flowZ: 0,
      }),
    } as unknown as ContinentalGenerator;
    const mesh = riverSurface(g, 0, 0, 64);
    expect(mesh.positions.length).toBeGreaterThan(0);
    expect([...mesh.positions, ...mesh.attributes].every(Number.isFinite)).toBe(
      true,
    );
  });
  it("is deterministic and independent of cell loading order", () => {
    const a = hydro(),
      b = hydro();
    b.sample(500, 210, base.height(500, 210));
    expect(a.sample(55, 2, base.height(55, 2))).toEqual(
      b.sample(55, 2, base.height(55, 2)),
    );
    expect(a.feature(0, 0).river).toEqual(b.feature(0, 0).river);
  });
  it("uses identical world coordinates across chunk boundaries", () => {
    const h = hydro(),
      left = h.sample(128 - 1e-6, 1, base.height(128 - 1e-6, 1)),
      right = h.sample(128 + 1e-6, 1, base.height(128 + 1e-6, 1));
    expect(Math.abs(left.height - right.height)).toBeLessThan(0.001);
    expect(Math.abs(left.level - right.level)).toBeLessThan(0.001);
  });
  it("varies width continuously along a river rather than per chunk", () => {
    const h = hydro(),
      values = Array.from(
        { length: 21 },
        (_, i) =>
          h.profile(
            edge,
            edge.ax + ((edge.bx - edge.ax) * i) / 20,
            edge.az + ((edge.bz - edge.az) * i) / 20,
          ).width,
      );
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.1);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(3 * 0.9);
    expect(Math.max(...values)).toBeLessThan(33);
  });
  it("has smooth widths and matching node widths at confluences", () => {
    const h = hydro(),
      next = h.feature(1, 0).river!,
      end = h.profile(edge, edge.bx, edge.bz),
      start = h.profile(next, next.ax, next.az);
    expect(end.width).toBeCloseTo(start.width, 8);
    const mid = h.profile(edge, 80, 0),
      near = h.profile(edge, 80.001, 0);
    expect(Math.abs(mid.width - near.width)).toBeLessThan(0.001);
  });
  it("carves a real bed below the water surface", () => {
    const h = hydro(),
      p = h.profile(edge, 90, 0),
      s = h.sample(p.x, p.z, base.height(p.x, p.z));
    expect(s.height).toBeLessThan(s.level - 0.5);
    expect(s.height).toBeLessThan(base.height(p.x, p.z));
    const depression = h.sample(p.x, p.z, -50);
    expect(depression.level - depression.height).toBeCloseTo(p.depth, 1);
    const bank = h.sample(
      p.x - p.vz * p.width * 0.65,
      p.z + p.vx * p.width * 0.65,
      -50,
    );
    expect(bank.height).toBeGreaterThan(p.level);
  });
  it("never slopes a channel profile uphill", () => {
    const h = hydro();
    let level = Infinity;
    for (let i = 0; i <= 40; i++) {
      const p = h.profile(
        edge,
        edge.ax + ((edge.bx - edge.ax) * i) / 40,
        edge.az + ((edge.bz - edge.az) * i) / 40,
      );
      expect(p.level).toBeLessThanOrEqual(level + 1e-7);
      level = p.level;
    }
  });
  it("bounds the channel with submerged inner banks and dry outer banks", () => {
    const h = hydro(),
      p = h.profile(edge, 90, 0),
      inner = h.sample(
        p.x - p.vz * p.width * 0.35,
        p.z + p.vx * p.width * 0.35,
        base.height(p.x, p.z),
      ),
      outer = h.sample(
        p.x - p.vz * (p.width + 20),
        p.z + p.vx * (p.width + 20),
        base.height(p.x, p.z),
      );
    expect(inner.height).toBeLessThan(inner.level);
    expect(outer.height).toBeGreaterThan(p.level);
  });
  it("connects downstream profiles to their outlet elevation", () => {
    const h = hydro(),
      p = h.profile(edge, edge.bx, edge.bz),
      next = h.feature(1, 0).river!;
    expect(p.level).toBe(next.ah);
    const ocean = { ...edge, bh: 0, outletStart: 0.9 };
    expect(h.profile(ocean, ocean.bx, ocean.bz).level).toBe(0);
  });
  it("retains terrain and buildings in saved worlds without water metadata", () => {
    const old = generationMetadata({ ...config, waterVersion: 2 });
    delete old.waterVersion;
    delete old.riverSettings;
    const restored = readGenerationMetadata(old),
      c = { ...config };
    applyGenerationMetadata(c, restored);
    expect(c.waterVersion).toBe(2);
    expect(
      (new TerrainGenerator(c).implementation as ContinentalGenerator)
        .hydrology,
    ).toBeInstanceOf(RegionalHydrology);
    expect(
      (new TerrainGenerator(c).implementation as ContinentalGenerator)
        .hydrology,
    ).not.toBeInstanceOf(RiverHydrology);
  });
  it("snapshots v3 parameters and sends the same metadata to worker generators", () => {
    const m = generationMetadata(config),
      c = { ...defaultConfig };
    applyGenerationMetadata(c, readGenerationMetadata(m));
    expect(c.waterVersion).toBe(3);
    expect(c.riverSettings).toEqual(riverSettings.get("terra:rivers"));
    expect(new TerrainGenerator(c).height(117, 83)).toBe(
      new TerrainGenerator({ ...c }).height(117, 83),
    );
  });
  it("generates matching heightmap collider data and clipped water attributes", () => {
    const g = new ContinentalGenerator(config),
      data = g.generateChunk(0, 0, false);
    const n = Math.round(Math.sqrt(data.positions.length / 3)) - 1;
    for (let z = 0; z <= n; z += 8)
      for (let x = 0; x <= n; x += 8)
        expect(data.positions[(z * (n + 1) + x) * 3 + 1]).toBeCloseTo(
          g.height((x * config.chunkSize) / n, (z * config.chunkSize) / n),
          4,
        );
    expect(data.waterAttributes?.length).toBe(data.waterPositions?.length);
  });
  it("queries ocean, inland water and dry ground with stable logical surfaces", () => {
    const terrain = new TerrainGenerator({ ...config, generatorVersion: 1 }),
      v = new WaterVolumeSystem(() => terrain);
    const s = v.query(0, -1, 0);
    expect(s.depth).toBe(
      Math.max(0, terrain.waterLevel(0, 0) - terrain.height(0, 0)),
    );
    expect(v.query(0, 10000, 0).isInside).toBe(false);
    expect(v.query(0, -1, 0).surfaceHeight).toBe(s.surfaceHeight);
  });
  it("queries bounded cave pools without using surface ocean height", () => {
    const v = new WaterVolumeSystem(() => new TerrainGenerator(config));
    v.underground = () => ({ water: -20, floor: -21 });
    expect(v.query(0, -20.5, 0)).toMatchObject({
      isInside: true,
      waterType: "cave",
      depth: 1,
    });
    expect(v.query(0, -19, 0).isInside).toBe(false);
  });
});
describe("water movement using the existing Rapier character", () => {
  it("follows camera pitch underwater without reversing the vertical look direction", async () => {
    const up = await swimmer(),
      down = await swimmer();
    up.p.teleport(0, -0.5, 0);
    down.p.teleport(0, -0.5, 0);
    up.run(40, { ...idle, z: -1 }, FIXED_DT, 0.6);
    down.run(40, { ...idle, z: -1 }, FIXED_DT, -0.6);
    expect(up.p.position.y).toBeGreaterThan(down.p.position.y + 0.4);
  });
  it("spends more effort swimming against the current than drifting downstream", async () => {
    const a = await swimmer(2),
      b = await swimmer(2);
    a.run(120, { ...idle, x: -1 });
    b.run(120, { ...idle, x: 1 });
    expect(a.p.stats.stamina).toBeLessThan(b.p.stats.stamina);
  });
  it("enters swimming and holds the head above water when idle", async () => {
    const f = await swimmer();
    f.run(300);
    expect(f.p.swimming.active).toBe(true);
    expect(f.p.position.y - f.p.height / 2 + 1.62).toBeGreaterThan(2);
    expect(f.p.position.y).toBeLessThan(2);
  });
  it("walks in shallow water without enabling swimming", async () => {
    const f = await swimmer();
    f.water.query = (x, y, z) => ({
      ...wet(x, y, z),
      surfaceHeight: -2.3,
      depth: 0.7,
      isInside: y <= -2.3,
    });
    f.p.teleport(0, -2.95, 0);
    f.run(80);
    expect(f.p.swimming.active).toBe(false);
    expect(f.p.state).toBe("Wading");
  });
  it("dives with held input, and surfaces with Space", async () => {
    const f = await swimmer();
    f.run(180);
    const surface = f.p.position.y;
    f.run(100, { ...idle, dive: true });
    expect(f.p.swimming.submerged).toBe(true);
    expect(f.p.position.y).toBeLessThan(surface - 1);
    f.run(150, { ...idle, ascend: true });
    expect(f.p.swimming.submerged).toBe(false);
  });
  it("drifts with a bounded gradual river current", async () => {
    const f = await swimmer(2);
    f.run(1);
    expect(f.p.position.x).toBeLessThan(0.005);
    f.run(119);
    expect(f.p.position.x).toBeGreaterThan(2.5);
    expect(f.p.position.x).toBeLessThan(4);
  });
  it("uses fixed steps consistently at different render rates and across chunk coordinates", async () => {
    const a = await swimmer(1),
      b = await swimmer(1);
    a.p.teleport(127, 0.5, 0);
    b.p.teleport(127, 0.5, 0);
    a.run(120, { ...idle, x: 1 });
    b.run(60, { ...idle, x: 1 }, FIXED_DT * 2);
    expect(a.p.position.distanceTo(b.p.position)).toBeLessThan(0.001);
    expect(a.p.position.x).toBeGreaterThan(128);
  });
  it("prevents movement into unloaded terrain while swimming", async () => {
    const f = await swimmer(2, false);
    f.run(120, { ...idle, x: 1 });
    expect(f.p.position.x).toBe(0);
  });
  it("collides with underwater walls rather than clipping through them", async () => {
    const f = await swimmer();
    f.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.1, 5, 10)
        .setTranslation(1, 0, 0)
        .setCollisionGroups(groups(Layers.building)),
    );
    f.run(120, { ...idle, x: 1 });
    expect(f.p.position.x).toBeLessThan(0.6);
  });
  it("returns to walking while physically swimming onto a rising bank", async () => {
    const f = await swimmer();
    f.physics.world.createCollider(
      RAPIER.ColliderDesc.trimesh(
        new Float32Array([0, -3, -5, 12, 3, -5, 0, -3, 5, 12, 3, 5]),
        new Uint32Array([0, 2, 1, 1, 2, 3]),
      ).setCollisionGroups(groups(Layers.terrain)),
    );
    f.water.query = (x, y, z) => {
      const bottom = -3 + x * 0.5;
      return {
        ...wet(x, y, z),
        bottomHeight: bottom,
        depth: Math.max(0, 2 - bottom),
        isInside: y < 2 && y >= bottom,
      };
    };
    let frames = 0;
    while (f.p.position.x < 10.5 && frames++ < 500) f.run(1, { ...idle, x: 1 });
    expect(f.p.position.x).toBeGreaterThan(10);
    expect(f.p.swimming.active).toBe(false);
    expect(f.p.grounded).toBe(true);
    expect(f.p.position.y - f.p.height / 2).toBeGreaterThan(2);
  });
  it("uses hysteresis to avoid state chatter around shallow water thresholds", async () => {
    const f = await swimmer();
    f.run(1);
    f.water.query = (x, y, z) => ({ ...wet(x, y, z), depth: 1.2 });
    f.run(1);
    expect(f.p.swimming.active).toBe(true);
    f.water.query = (x, y, z) => ({ ...wet(x, y, z), depth: 0.95 });
    f.run(1);
    expect(f.p.swimming.active).toBe(false);
  });
  it("depletes oxygen from head submersion, recovers in air and persists it", () => {
    const { s } = survival();
    s.step(5, env);
    expect(s.stats.oxygen).toBe(70);
    const saved = s.snapshot();
    s.restore(saved, "oxygen");
    expect(s.stats.oxygen).toBe(70);
    s.step(1, { ...env, headSubmerged: false });
    expect(s.stats.oxygen).toBe(92);
  });
  it("drowns gradually and labels the death rather than instantly killing on submersion", () => {
    const { s } = survival();
    s.stats.oxygen = 0;
    s.step(1, env);
    expect(s.stats.health).toBe(95);
    s.stats.health = 2;
    s.step(1, env);
    expect(s.state.deathReason).toBe("Drowning");
  });
});
describe("fishing, inventory, cooking and mods", () => {
  it("holds a caught fish for a full pack and transfers it only after space is available", () => {
    const f = fisher();
    f.inventory.atomic((d) => {
      for (let i = 0; i < 36; i++)
        if (!d.slots[i]) addToDraft(d, "stone-axe", 1, [i]);
      return true;
    });
    f.start();
    while (f.service.phase !== "bite") f.service.step(FIXED_DT, false);
    for (let i = 0; i < 3000 && String(f.service.phase) !== "reward"; i++)
      f.service.step(FIXED_DT, f.service.tension < 0.65);
    expect(f.service.phase).toBe("reward");
    expect(f.state.catches).toBe(0);
    const id = f.service.fish!.itemId;
    f.inventory.atomic((d) => {
      const i = d.slots.findIndex((a) => a?.itemId === "stone-axe");
      d.slots[i] = null;
      return true;
    });
    f.service.step(FIXED_DT, true);
    expect(f.state.catches).toBe(1);
    expect(f.inventory.count(id)).toBe(1);
  });
  it("cooks a caught fish in the real fueled campfire and consumes its output", () => {
    const f = survival();
    f.inventory.add("campfire", 1);
    f.inventory.add("wood", 1);
    f.inventory.add("trout", 1);
    f.buildings.restore(null, "fish-cook");
    const placed = f.buildings.place(
      {
        type: "campfire",
        position: [0, 0, 0],
        yaw: 0,
        grounded: true,
        supportIds: [],
      },
      () => ({ ok: true }),
    );
    expect(placed.ok).toBe(true);
    expect(f.s.addFuel(placed.id!)).toBe(true);
    if (!f.buildings.get(placed.id!)!.lit)
      expect(f.s.toggleFire(placed.id!)).toBe(true);
    expect(f.s.cook(placed.id!, "trout")).toBe(true);
    expect(f.inventory.count("trout")).toBe(0);
    f.s.step(9, { ...env, headSubmerged: false, inWater: false });
    expect(f.buildings.get(placed.id!)?.container?.slots[1]?.itemId).toBe(
      "cooked-fish",
    );
    expect(f.s.takeFireItem(placed.id!)).toBe(true);
    f.s.stats.hunger = 50;
    const slot = f.inventory.slots.findIndex(
      (a) => a?.itemId === "cooked-fish",
    );
    expect(f.s.use(slot)).toBe(true);
    f.s.step(1, { ...env, headSubmerged: false, inWater: false });
    expect(f.s.stats.hunger).toBeGreaterThan(80);
    expect(f.inventory.count("cooked-fish")).toBe(0);
  });
  it("validates a ballistic cast against water and intervening walls", () => {
    const hit = castFishing([0, 4, 0], [0, -0.1, -1], 20, wet, () => Infinity);
    expect(hit?.point[1]).toBe(2);
    expect(
      castFishing([0, 4, 0], [0, -0.1, -1], 20, wet, () => 0.001),
    ).toBeNull();
    expect(
      castFishing(
        [0, 4, 0],
        [0, -0.1, -1],
        20,
        (x, y, z) => ({ ...wet(x, y, z), isInside: false }),
        () => Infinity,
      ),
    ).toBeNull();
  });
  it("requires equipment for casting, and wears the rod when hooking rather than on a harmless cast", () => {
    const f = fisher();
    f.start();
    // The existing gameplay defers bait loss to bites and line loss to breaks.
    expect(f.inventory.count("fishing-bait")).toBe(10);
    expect(f.inventory.count("fishing-line")).toBe(10);
    expect(f.inventory.get(30)?.durability).toBe(120);
    expect(f.state.castSequence).toBe(1);
    while(f.service.phase!=="bite")f.service.step(FIXED_DT,false);
    f.service.step(FIXED_DT,true);
    expect(f.service.phase).toBe("reeling");
    expect(f.inventory.get(30)?.durability).toBe(119);
    expect(f.inventory.count("fishing-line")).toBe(10);
  });
  it("schedules deterministic bites and gives time to react", () => {
    const a = fisher(),
      b = fisher();
    a.start();
    b.start();
    for (let i = 0; i < 1800 && a.service.phase !== "bite"; i++) {
      a.service.step(FIXED_DT, false);
      b.service.step(FIXED_DT, false);
    }
    expect(a.service.phase).toBe("bite");
    expect(a.service.fish?.id).toBe(b.service.fish?.id);
    a.service.step(2.1, false);
    expect(a.service.phase).toBe("idle");
    expect(a.state.catches).toBe(0);
  });
  it("breaks an over-tensioned line and rewards a controlled catch exactly once", () => {
    const f = fisher();
    f.start();
    while (f.service.phase !== "bite") f.service.step(FIXED_DT, false);
    for (let i = 0; i < 2000 && String(f.service.phase) !== "idle"; i++)
      f.service.step(FIXED_DT, true);
    expect(f.state.catches).toBe(0);
    expect(f.service.message).toContain("snapped");
    f.start();
    while (f.service.phase !== "bite") f.service.step(FIXED_DT, false);
    const id = f.service.fish!.itemId;
    for (let i = 0; i < 3000 && String(f.service.phase) !== "idle"; i++)
      f.service.step(FIXED_DT, f.service.tension < 0.65);
    expect(f.state.catches).toBe(1);
    expect(f.inventory.count(id)).toBe(1);
    f.service.step(1, true);
    expect(f.inventory.count(id)).toBe(1);
  });
  it("distributes at least five species by water, depth, climate, time, rain and bait", () => {
    const e = fisher().e,
      b = baitRegistry.get("terra:grub")!,
      trout = fishRegistry.get("terra:trout")!,
      cod = fishRegistry.get("terra:cod")!;
    expect(fishRegistry.all().length).toBeGreaterThanOrEqual(5);
    expect(fishWeight(cod, e, b)).toBe(0);
    expect(fishWeight(trout, e, b)).toBeGreaterThan(
      fishWeight(trout, { ...e, hour: 12, rain: 0 }, b),
    );
    expect(fishWeight(trout, { ...e, temperature: 40 }, b)).toBe(0);
  });
  it("integrates fish cooking, nutrients and backwards compatible oxygen/fishing saves", () => {
    for (const f of fishRegistry.all()) {
      expect(COOKING_RECIPES[f.itemId].output).toBe("cooked-fish");
      expect(CONSUMABLES[f.itemId].status?.id).toBe("food-poisoning");
    }
    expect(CONSUMABLES["cooked-fish"].hunger).toBeGreaterThan(30);
    const old = readSave(null, "new", config).data;
    delete old.water;
    delete old.survival;
    expect(readSave(old, "new").data.water).toEqual({
      castSequence: 0,
      catches: 0,
    });
    expect(survival().s.stats.oxygen).toBe(100);
  });
  it("validates mod fish/rod/water settings transactionally without replacing old generation", () => {
    const baseline = captureCatalog();
    expect(
      prepareMods(
        [
          {
            manifest: JSON.parse(fishingExample),
            source: "example",
            fingerprint: "example",
          },
        ],
        baseline,
      ).catalog.rods["terra:rod"].strength,
    ).toBe(1.15);
    clean.push(() => {
      commitCatalog(baseline);
      modSession.configure([]);
    });
    const rod = {
        ...rodRegistry.get("terra:rod")!,
        id: "fishingtest:rod",
        itemId: "fishingtest:rod-item",
      },
      item = { ...baseline.items["fishing-rod"], id: rod.itemId };
    const prepared = prepareMods(
      [
        {
          manifest: {
            id: "fishingtest",
            apiVersion: 1,
            version: "1.0.0",
            name: "Fishing mod",
            content: { items: { add: [item] }, rods: { add: [rod] } },
          },
          source: "test",
          fingerprint: "test",
        },
      ],
      baseline,
    );
    installMods(prepared);
    expect(rodRegistry.get(rod.id)?.range).toBe(24);
    const invalid = structuredClone(prepared.catalog);
    invalid.rivers["terra:rivers"].maxWidth = 200;
    expect(() => validateCatalog(invalid)).toThrow("Invalid river");
  });
});
