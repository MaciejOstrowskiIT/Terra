import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { PhysicsWorld, groups, Layers } from "../src/physics/PhysicsWorld";
import { TerrainPhysicsManager } from "../src/physics/TerrainPhysicsManager";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { defaultConfig } from "../src/world/types";
import {
  PlayerController,
  type MovementInput,
} from "../src/player/PlayerController";
import { WaterVolumeSystem } from "../src/water/WaterVolumeSystem";
import { VehicleStore, type VehicleRecord } from "../src/vehicles/VehicleStore";
import {
  VehicleController,
  registerVehicleStrategy,
  type VehicleMotionContext,
} from "../src/vehicles/VehicleController";
import { vehicleRegistry } from "../src/vehicles/VehicleRegistry";
import { vehicleGeometry } from "../src/vehicles/VehicleModels";
import { BuildingService } from "../src/building/BuildingService";
import { InventoryService } from "../src/inventory/InventoryService";
import {
  captureCatalog,
  commitCatalog,
  validateCatalog,
} from "../src/mods/ModCatalog";
import {
  IndexedDBMutationRepository,
  WorldMutationStore,
  readSave,
} from "../src/persistence/WorldMutationStore";
import { ClientPrediction } from "../src/network/ClientPrediction";
import { idleMove, type SelfState } from "../src/network/Protocol";
import { prepareMods } from "../src/mods/ModLoader";
import { itemRegistry } from "../src/items/ItemRegistry";
import { buildingRegistry } from "../src/building/BuildingRegistry";
import { contentManifest } from "../src/network/ContentManifest";

const idle: MovementInput = {
  x: 0,
  z: 0,
  jump: false,
  sprint: false,
  crouch: false,
};
const config = {
  ...defaultConfig,
  seed: "vehicles",
  generatorVersion: 1 as const,
  amplitude: 0,
  seaLevel: 2,
  vegetationDensity: 0,
  resolution: 8,
};
const record = (definition = "wooden-boat", x = 10, z = 10): VehicleRecord => ({
  id: "b1:vehicles:1",
  definition,
  position: [x, definition === "bicycle" ? 0.64 : 1.95, z],
  yaw: 0,
  velocity: [0, 0, 0],
  health: 200,
  owner: "one",
});

describe("vehicle physics and seat authority", () => {
  let physics: PhysicsWorld,
    terrain: TerrainPhysicsManager,
    generator: TerrainGenerator,
    water: WaterVolumeSystem,
    store: VehicleStore,
    vehicles: VehicleController;
  const actors = new Map<
    string,
    { player: PlayerController; input: MovementInput }
  >();
  let wet = true,
    supported = true;
  beforeEach(async () => {
    physics = await PhysicsWorld.create();
    terrain = new TerrainPhysicsManager(physics, config);
    generator = new TerrainGenerator(config);
    // An actual Rapier floor; terrain support readiness is controlled independently.
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(400, 1, 400)
        .setTranslation(0, -1, 0)
        .setCollisionGroups(groups(Layers.terrain)),
    );
    water = new WaterVolumeSystem(() => generator);
    wet = supported = true;
    vi.spyOn(water, "query").mockImplementation((_x, y, _z) => ({
      surfaceHeight: wet ? 2 : -Infinity,
      bottomHeight: 0,
      depth: wet ? 2 : 0,
      isInside: wet && y <= 2,
      flowVelocity: { x: 0.4, y: 0, z: 0 },
      id: "river",
      waterType: "river",
    }));
    store = new VehicleStore();
    store.restore({ version: 1, records: [record()] }, "vehicles");
    vehicles = new VehicleController(
      store,
      physics,
      water,
      () => generator,
      () => supported,
    );
    actors.clear();
    physics.world.step();
  });
  afterEach(() => {
    vehicles.dispose();
    for (const a of actors.values()) a.player.dispose();
    terrain.dispose();
    physics.dispose();
    vi.restoreAllMocks();
  });
  function player(id: string, x = 12): PlayerController {
    const p = new PlayerController(physics, terrain);
    p.teleport(x, 2, 10);
    actors.set(id, { player: p, input: { ...idle } });
    return p;
  }
  function run(seconds: number): void {
    for (let i = 0; i < seconds * 60; i++) {
      vehicles.step(1 / 60, actors);
      physics.world.step();
      for (const a of actors.values()) a.player.afterStep();
    }
  }

  it("runs registered vehicle preparation and movement without controller branches", () => {
    const original = vehicleRegistry.all();
    const prepare = vi.fn((context: VehicleMotionContext) => {
      context.slope = 0.125;
    });
    const strategy = vi.fn((context: VehicleMotionContext) => {
      expect(context.slope).toBe(0.125);
      context.record.velocity[0] = 1;
    });
    registerVehicleStrategy("test:flight", strategy, prepare);
    vehicleRegistry.register({
      ...vehicleRegistry.get("wooden-boat")!,
      id: "test:aircraft",
      type: "AIR",
      strategy: "test:flight",
    });
    try {
      const aircraft = { ...record(), definition: "test:aircraft" };
      store.restore({ version: 1, records: [aircraft] }, "vehicles");
      player("one");
      run(1 / 60);
      expect(prepare).toHaveBeenCalledTimes(1);
      expect(strategy).toHaveBeenCalledTimes(1);
      expect(store.records.get(aircraft.id)!.position[0]).toBeGreaterThan(10);
    } finally {
      vehicleRegistry.replaceAll(original);
    }
  });

  it("keeps an unattended helicopter grounded and climbs only on pilot input", () => {
    wet = false;
    const helicopter = {
      ...record("helicopter"),
      position: [10, 1.02, 10] as [number, number, number],
    };
    store.restore({ version: 1, records: [helicopter] }, "vehicles");
    const pilot = player("one");
    run(2);
    const current = store.records.get(helicopter.id)!;
    expect(current.position[1]).toBeCloseTo(1.02, 3);
    expect(current.velocity[1]).toBe(0);
    expect(vehicles.enter("one", helicopter.id, pilot).ok).toBe(true);
    // Runtime inputs include absolute camera heading; looking away must not spin the hull.
    Object.assign(actors.get("one")!.input, { yaw: 2.4 });
    run(0.5);
    expect(current.position[1]).toBeCloseTo(1.02, 3);
    expect(current.yaw).toBe(0);
    actors.get("one")!.input = { ...idle, jump: true };
    run(0.5);
    expect(current.position[1]).toBeGreaterThan(1.5);
    expect(current.velocity[1]).toBeGreaterThan(0);
    actors.get("one")!.input = { ...idle, x: 1 };
    run(0.25);
    expect(current.yaw).toBeLessThan(0);
  });

  it("automatically brakes an unattended bicycle without sending jump input", () => {
    wet = false;
    const bicycle = record("bicycle");
    bicycle.velocity = [0, 0, -5];
    store.restore({ version: 1, records: [bicycle] }, "vehicles");
    player("one");
    run(0.2);
    const current = store.records.get(bicycle.id)!;
    expect(Math.hypot(current.velocity[0], current.velocity[2])).toBeLessThan(
      0.5,
    );
    expect(vehicles.riders.size).toBe(0);
  });

  it("floats, follows currents and paddles/turns without depending on water chunk identity", () => {
    const p = player("one");
    expect(vehicles.enter("one", record().id, p).ok).toBe(true);
    run(1);
    const boat = store.records.get(record().id)!;
    expect(boat.position[1]).toBeCloseTo(1.95, 1);
    expect(boat.position[0]).toBeGreaterThan(10.05);
    actors.get("one")!.input = { ...idle, z: -1, x: 0.3 };
    run(3);
    expect(boat.yaw).toBeLessThan(-0.5);
    expect(Math.hypot(...boat.velocity)).toBeGreaterThan(0.5);
    expect(p.mounted?.seat).toBe(0);
    expect(p.enabled).toBe(false);
    expect(p.grounded).toBe(false);
  });
  it("packs a vehicle atomically, rejects duplicates and preserves damage on replacement", () => {
    const inventory = new InventoryService();
    const owner = player("one");
    const vehicle = store.records.get(record().id)!;
    vehicle.health = 123;
    run(1 / 60);
    store.onChange = () => {
      expect(inventory.count("wooden-boat")).toBe(1);
      expect(store.records.size).toBe(0);
    };
    expect(vehicles.pickup("one", vehicle.id, owner, inventory).ok).toBe(true);
    expect(vehicles.bodies.has(vehicle.id)).toBe(false);
    expect(vehicles.pickup("one", vehicle.id, owner, inventory).ok).toBe(false);
    expect(inventory.count("wooden-boat")).toBe(1);
    expect(inventory.get(0)?.metadata?.vehicleHealth).toBe(123);
    store.onChange = () => {};
    const restored = new InventoryService();
    restored.restore(inventory.snapshot());
    const buildings = new BuildingService(restored);
    buildings.restore(null, "vehicles");
    buildings.reserveIdentifiers([vehicle.id]);
    buildings.vehiclePlacement = {
      validate: () => ({ ok: true }),
      commit: (p) => store.create(p),
    };
    expect(
      buildings.place(
        {
          type: "wooden-boat",
          position: [10, 2, 10],
          yaw: 0,
          grounded: true,
          supportIds: [],
        },
        () => ({ ok: true }),
      ).ok,
    ).toBe(true);
    expect([...store.records.values()][0].health).toBe(123);
    expect(restored.count("wooden-boat")).toBe(0);
  });
  it("rejects packing occupied, moving, foreign, hidden, distant vehicles or a full backpack", () => {
    const inventory = new InventoryService();
    const owner = player("one");
    const vehicle = store.records.get(record().id)!;
    const pack = () => vehicles.pickup("one", vehicle.id, owner, inventory);
    vehicle.owner = "two";
    expect(pack().ok).toBe(false);
    vehicle.owner = "one";
    vehicle.velocity[0] = 2;
    expect(pack().ok).toBe(false);
    vehicle.velocity[0] = 0;
    owner.teleport(50, 2, 10);
    expect(pack().ok).toBe(false);
    owner.teleport(12, 2, 10);
    const obstacle = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.2, 2, 2)
        .setTranslation(11, 2, 10)
        .setCollisionGroups(groups(Layers.building)),
    );
    physics.world.step();
    expect(pack().ok).toBe(false);
    physics.world.removeCollider(obstacle, false);
    const passenger = player("two", 8);
    expect(vehicles.enter("two", vehicle.id, passenger).ok).toBe(true);
    expect(pack().ok).toBe(false);
    expect(vehicles.exit("two").ok).toBe(true);
    expect(inventory.add("wooden-boat", 36).ok).toBe(true);
    expect(pack().ok).toBe(false);
    expect(inventory.count("wooden-boat")).toBe(36);
    expect(store.records.has(vehicle.id)).toBe(true);
  });
  it("reserves two seats atomically, rejects a third rider and safely restores walking", () => {
    const a = player("one"),
      b = player("two", 8),
      c = player("three", 12.5);
    expect(vehicles.enter("one", record().id, a).ok).toBe(true);
    expect(vehicles.enter("two", record().id, b).ok).toBe(true);
    expect(a.mounted?.seat).toBe(0);
    expect(b.mounted?.seat).toBe(1);
    expect(vehicles.enter("three", record().id, c).ok).toBe(false);
    expect(vehicles.exit("one").ok).toBe(true);
    expect(a.enabled).toBe(true);
    expect(a.mounted).toBeNull();
    expect(vehicles.enter("three", record().id, c).ok).toBe(true);
    expect(c.mounted?.seat).toBe(0);
  });
  it("releases a disconnected driver's seat and retains a passenger", () => {
    const a = player("one"),
      b = player("two", 8);
    vehicles.enter("one", record().id, a);
    vehicles.enter("two", record().id, b);
    actors.delete("one");
    run(0.1);
    expect(vehicles.riders.has("one")).toBe(false);
    expect(b.mounted?.seat).toBe(1);
    a.dispose();
  });
  it("cannot board through a wall or from a forged distant position", () => {
    const p = player("one", 30);
    expect(vehicles.enter("one", record().id, p).ok).toBe(false);
    p.teleport(12, 2, 10);
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.1, 3, 3)
        .setTranslation(11, 2, 10)
        .setCollisionGroups(groups(Layers.building)),
    );
    physics.world.step();
    expect(vehicles.enter("one", record().id, p).ok).toBe(false);
  });
  it("collides with banks, bounds speed and records collision damage", () => {
    const p = player("one");
    vehicles.enter("one", record().id, p);
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(8, 3, 0.2)
        .setTranslation(10, 2, 4)
        .setCollisionGroups(groups(Layers.terrain)),
    );
    actors.get("one")!.input = { ...idle, z: -1 };
    run(8);
    expect(store.records.get(record().id)!.position[2]).toBeGreaterThan(5.7);
    const boat = store.records.get(record().id)!;
    boat.velocity = [0, 0, -12];
    run(0.1);
    expect(boat.health).toBeLessThan(200);
  });
  it("sleeps/unloads distant hulls and waits for collision before moving", () => {
    const p = player("one");
    run(0.1);
    expect(vehicles.bodies.size).toBe(1);
    p.teleport(1000, 2, 1000);
    run(0.1);
    expect(vehicles.bodies.size).toBe(0);
    p.teleport(12, 2, 10);
    supported = false;
    expect(vehicles.enter("one", record().id, p).ok).toBe(false);
    const before = [...store.records.get(record().id)!.position];
    run(1);
    expect(store.records.get(record().id)!.position).toEqual(before);
  });
  it("crosses a 128 m water chunk boundary using the actual WaterVolume queries", () => {
    vi.mocked(water.query).mockRestore();
    const boat = store.records.get(record().id)!;
    boat.position[0] = 127.5;
    boat.yaw = -Math.PI / 2;
    const p = player("one", 129);
    expect(vehicles.enter("one", boat.id, p).ok).toBe(true);
    actors.get("one")!.input = { ...idle, z: -1 };
    run(3);
    expect(boat.position[0]).toBeGreaterThan(130);
    expect(boat.position[1]).toBeCloseTo(
      water.query(...boat.position).surfaceHeight - 0.05,
      1,
    );
  });
  it.each([20, 30, 40, -30])(
    "climbs a %i degree hill from flat ground without losing all drive",
    (degrees) => {
      wet = false;
      const grade = Math.tan((Math.abs(degrees) * Math.PI) / 180);
      vi.spyOn(generator, "height").mockImplementation((_x, z) =>
        Math.max(0, (8 - z) * grade),
      );
      physics.world.createCollider(
        RAPIER.ColliderDesc.trimesh(
          new Float32Array([
            0,
            0,
            8,
            20,
            0,
            8,
            0,
            40 * grade,
            -32,
            20,
            40 * grade,
            -32,
          ]),
          new Uint32Array([0, 1, 2, 1, 3, 2]),
        ).setCollisionGroups(groups(Layers.terrain)),
      );
      const bike = record("bicycle");
      if (degrees < 0) bike.yaw = Math.PI;
      store.restore({ version: 1, records: [bike] }, "vehicles");
      physics.world.step();
      const p = player("one");
      p.teleport(12, 0.1, 10);
      expect(vehicles.enter("one", bike.id, p).ok).toBe(true);
      actors.get("one")!.input = { ...idle, z: degrees < 0 ? 1 : -1 };
      run(6);
      const moved = store.records.get(bike.id)!;
      expect(moved.position[2]).toBeLessThan(2);
      expect(moved.position[1]).toBeGreaterThan(2);
      expect(moved.health).toBe(200);
    },
  );
  it("cannot turn a steep face into a climbable hill", () => {
    wet = false;
    const grade = Math.tan(Math.PI / 3);
    vi.spyOn(generator, "height").mockImplementation((_x, z) =>
      Math.max(0, (8 - z) * grade),
    );
    physics.world.createCollider(
      RAPIER.ColliderDesc.trimesh(
        new Float32Array([
          0,
          0,
          8,
          20,
          0,
          8,
          0,
          40 * grade,
          -32,
          20,
          40 * grade,
          -32,
        ]),
        new Uint32Array([0, 1, 2, 1, 3, 2]),
      ).setCollisionGroups(groups(Layers.terrain)),
    );
    const bike = record("bicycle");
    store.restore({ version: 1, records: [bike] }, "vehicles");
    physics.world.step();
    const p = player("one");
    p.teleport(12, 0.1, 10);
    expect(vehicles.enter("one", bike.id, p).ok).toBe(true);
    actors.get("one")!.input = { ...idle, z: -1 };
    run(6);
    expect(store.records.get(bike.id)!.position[2]).toBeGreaterThan(6);
  });
  it("follows an uneven ramp using the matching Rapier floor", () => {
    wet = false;
    const bike = record("bicycle");
    bike.position = [10, 0.9, 7];
    store.restore({ version: 1, records: [bike] }, "vehicles");
    const angle = 0.1;
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(3, 0.1, 8)
        .setTranslation(10, 0.8, 0)
        .setRotation({
          x: Math.sin(angle / 2),
          y: 0,
          z: 0,
          w: Math.cos(angle / 2),
        })
        .setCollisionGroups(groups(Layers.terrain)),
    );
    physics.world.step();
    const p = player("one", 12);
    p.teleport(12, 0.3, 7);
    expect(vehicles.enter("one", bike.id, p).ok).toBe(true);
    actors.get("one")!.input = { ...idle, z: -1 };
    run(1.2);
    const moved = store.records.get(bike.id)!;
    expect(moved.position[2]).toBeLessThan(5);
    expect(moved.position[1]).toBeGreaterThan(1);
  });
  it("rides a bicycle, brakes and refuses propulsion in deep water", () => {
    wet = false;
    store.restore({ version: 1, records: [record("bicycle")] }, "vehicles");
    const p = player("one");
    expect(vehicles.enter("one", record().id, p).ok).toBe(true);
    actors.get("one")!.input = { ...idle, z: -1, sprint: true };
    run(2);
    const bike = store.records.get(record().id)!;
    expect(Math.hypot(bike.velocity[0], bike.velocity[2])).toBeGreaterThan(5);
    actors.get("one")!.input = { ...idle, jump: true };
    run(1);
    expect(Math.hypot(bike.velocity[0], bike.velocity[2])).toBeLessThan(0.1);
    wet = true;
    actors.get("one")!.input = { ...idle, z: -1 };
    run(1);
    expect(Math.hypot(bike.velocity[0], bike.velocity[2])).toBeLessThan(0.1);
  });
  it("reconciles a mounted client without replaying walking or granting movement", () => {
    const p = player("one");
    const prediction = new ClientPrediction(p, physics, 30);
    const state = {
      ...p.movementSnapshot(),
      ...p.position,
      yaw: 0,
      pitch: 0,
      seq: 1,
      tick: 1,
      state: "Driving",
      health: 100,
      stamina: 100,
      equipment: "hands",
      name: "one",
      vehicle: { id: record().id, seat: 0 },
    } as SelfState;
    prediction.reconcile(state);
    const before = p.position.clone();
    prediction.predict({ ...idleMove(), seq: 2, z: -1 });
    expect(p.mounted).toEqual(state.vehicle);
    expect(p.enabled).toBe(false);
    expect(p.position.distanceTo(before)).toBe(0);
    prediction.reconcile({ ...state, tick: 2, seq: 2, vehicle: null });
    expect(p.enabled).toBe(true);
    expect(p.mounted).toBeNull();
  });
});

it("craftable placement consumes one item and writes a vehicle instead of a static building", () => {
  const inventory = new InventoryService(),
    buildings = new BuildingService(inventory),
    store = new VehicleStore();
  buildings.restore(undefined, "vehicles");
  store.restore(undefined, "vehicles");
  buildings.vehiclePlacement = {
    validate: () => ({ ok: true }),
    commit: (p) => store.create(p),
  };
  inventory.add("wooden-boat", 1);
  const result = buildings.place(
    {
      type: "wooden-boat",
      position: [10, 2, 10],
      yaw: 0,
      grounded: true,
      supportIds: [],
    },
    () => ({ ok: true }),
  );
  expect(result.ok).toBe(true);
  expect(store.records.size).toBe(1);
  expect(buildings.pieces.size).toBe(0);
  expect(inventory.count("wooden-boat")).toBe(0);
  expect(
    buildings.place(
      {
        type: "wooden-boat",
        position: [10, 2, 10],
        yaw: 0,
        grounded: true,
        supportIds: [],
      },
      () => ({ ok: true }),
    ).ok,
  ).toBe(false);
  expect(buildings.snapshot().nextId).toBe(2);
});

it("persists vehicle transforms/durability to IndexedDB, isolates worlds and preserves old saves", async () => {
  const repository = await IndexedDBMutationRepository.open("vehicle-tests");
  const store = new WorldMutationStore(repository);
  const saveConfig = { ...defaultConfig, seed: "vehicles" };
  await store.loadSeed("vehicles", saveConfig);
  store.vehicles.restore({ version: 1, records: [record()] }, "vehicles");
  store.vehicles.onChange();
  await store.flush();
  const saved = await repository.load("vehicles");
  expect(
    readSave(saved, "vehicles", saveConfig).data.vehicles?.records,
  ).toHaveLength(1);
  const restored = new VehicleStore();
  restored.restore(
    readSave(saved, "vehicles", config).data.vehicles,
    "vehicles",
  );
  expect(restored.snapshot()).toEqual(store.vehicles.snapshot());
  restored.restore(store.vehicles.snapshot(), "other");
  expect(restored.records.size).toBe(0);
  expect(readSave(undefined, "vehicles", config).incompatible).toBeFalsy();
  await store.loadSeed("other", { ...saveConfig, seed: "other" });
  expect(store.vehicles.records.size).toBe(0);
  store.dispose();
});

it("validates modded vehicle definitions and creates reusable finite procedural models", () => {
  const base = captureCatalog(),
    modified = structuredClone(base);
  modified.vehicles["test:canoe"] = {
    ...structuredClone(vehicleRegistry.get("wooden-boat")!),
    id: "test:canoe",
    speed: 6,
  };
  expect(() => validateCatalog(modified)).not.toThrow();
  try {
    commitCatalog(modified);
    expect(vehicleRegistry.get("test:canoe")?.speed).toBe(6);
  } finally {
    commitCatalog(base);
  }
  modified.vehicles["test:canoe"].speed = Infinity;
  expect(() => validateCatalog(modified)).toThrow(/vehicle/);
  for (const name of ["boat", "bicycle"]) {
    const g = vehicleGeometry(name);
    expect(g.boundingSphere?.radius).toBeGreaterThan(0.5);
    expect([...g.getAttribute("position").array].every(Number.isFinite)).toBe(
      true,
    );
    g.dispose();
  }
});

it("registers a placeable mod vehicle through the actual mod API", () => {
  const base = captureCatalog();
  const prepared = prepareMods([
    {
      manifest: {
        apiVersion: 1,
        id: "vehicle-demo",
        version: "1.0.0",
        name: "Vehicle Demo",
      },
      source: "fixture",
      fingerprint: "vehicle-test",
      setup(api) {
        api.vehicles.register({
          ...structuredClone(api.vehicles.get("wooden-boat")!),
          id: "vehicle-demo:canoe",
          name: "Canoe",
        });
        api.items.register({
          ...structuredClone(api.items.get("wooden-boat")!),
          id: "vehicle-demo:canoe",
          name: "Canoe",
        });
      },
    },
  ]);
  try {
    commitCatalog(prepared.catalog);
    expect(vehicleRegistry.get("vehicle-demo:canoe")?.strategy).toBe("paddles");
    expect(itemRegistry.get("vehicle-demo:canoe")?.placeable?.kind).toBe(
      "vehicle",
    );
    expect(buildingRegistry.get("vehicle-demo:canoe")?.vehicle).toBe(
      "vehicle-demo:canoe",
    );
  } finally {
    commitCatalog(base);
  }
});

it("preserves the pre-vehicle PostgreSQL world identity while verifying new content in handshakes", async () => {
  const base = captureCatalog(),
    old = structuredClone(base);
  const worldHash = await contentManifest(true),
    handshake = await contentManifest();
  old.vehicles = {};
  for (const id of ["wooden-boat", "bicycle"]) {
    delete old.items[id];
    delete old.recipes[id];
    delete old.buildings[id];
  }
  try {
    commitCatalog(old);
    expect(await contentManifest(true)).toBe(worldHash);
    expect(await contentManifest()).not.toBe(handshake);
  } finally {
    commitCatalog(base);
  }
});
