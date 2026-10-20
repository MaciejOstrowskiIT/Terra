import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three/webgpu";
import {
  IndexedDBMutationRepository,
  readSave,
  WorldMutationStore,
  type ResourceMutation,
} from "../src/persistence/WorldMutationStore";
import { resourceId } from "../src/resources/ResourceIdentity";
import { ITEMS } from "../src/items/ItemDefinitions";
import {
  applyResourceHit,
  AttackCooldown,
} from "../src/resources/HarvestingRules";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { generateVegetation } from "../src/world/VegetationGenerator";
import {
  defaultConfig as worldDefaults,
  type ChunkData,
} from "../src/world/types";
import { DetailResources, TerrainChunk } from "../src/world/TerrainChunk";
import { groups, Layers, PhysicsWorld } from "../src/physics/PhysicsWorld";
import { TerrainPhysicsManager } from "../src/physics/TerrainPhysicsManager";
import { ResourceTargeting } from "../src/resources/ResourceTargeting";
import { GatheringSystem } from "../src/resources/GatheringSystem";
import {
  HarvestEffects,
  type HarvestFeedback,
} from "../src/resources/HarvestEffects";
const defaultConfig = { ...worldDefaults, generatorVersion: 1 as const };

let databaseIndex = 0;
const address = (seed: string, kind: "tree" | "rock" = "tree", index = 7) => ({
  id: resourceId(seed, kind, 0, 0, index),
  kind,
  chunkX: 0,
  chunkZ: 0,
});

describe("stable identity and data-driven harvesting", () => {
  it("normalizes numeric seeds and distinguishes types, cells, indices and chunk sizes", () => {
    expect(resourceId(42, "tree", -1, 2, 7)).toBe(
      resourceId("42", "tree", -1, 2, 7),
    );
    const ids = [
      resourceId("x", "tree", -1, 2, 7),
      resourceId("x", "rock", -1, 2, 7),
      resourceId("x", "tree", -2, 2, 7),
      resourceId("x", "tree", -1, 2, 8),
      resourceId("y", "tree", -1, 2, 7),
      resourceId("x", "tree", -1, 2, 7, 64),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("preserves placement keys when density expands the candidate prefix", () => {
    const low = new TerrainGenerator({
        ...defaultConfig,
        vegetationDensity: 0.5,
      }),
      high = new TerrainGenerator(defaultConfig);
    const a = generateVegetation(low, 0, 0),
      b = generateVegetation(high, 0, 0);
    expect(a.length).toBeGreaterThan(0);
    for (const detail of a)
      expect(b.find((other) => other.spawnIndex === detail.spawnIndex)).toEqual(
        detail,
      );
    expect(
      generateVegetation(
        new TerrainGenerator({ ...defaultConfig, resolution: 32 }),
        0,
        0,
      ),
    ).toEqual(b);
  });
  it("makes the axe effective on trees and the pickaxe effective on rocks", () => {
    expect(
      applyResourceHit(address("a"), undefined, ITEMS["stone-axe"])!.damage,
    ).toBe(40);
    expect(
      applyResourceHit(address("a"), undefined, ITEMS["stone-pickaxe"])!.damage,
    ).toBe(10);
    expect(
      applyResourceHit(address("a", "rock"), undefined, ITEMS["stone-pickaxe"])!
        .damage,
    ).toBe(50);
    expect(
      applyResourceHit(address("a", "rock"), undefined, ITEMS["stone-axe"])!
        .damage,
    ).toBe(8);
    expect(applyResourceHit(address("a"), undefined, ITEMS.hands)!.damage).toBe(
      12,
    );
    expect(applyResourceHit(address("a"), undefined, ITEMS.wood)).toBeNull();
  });
  it.each(["tree", "rock"] as const)(
    "awards the exact total yield with mixed tools and never rewards an already removed %s",
    (kind) => {
      let state: ResourceMutation | undefined,
        total = 0,
        i = 0;
      const id = address("mixed", kind);
      while (!state?.removed && i < 100) {
        const result = applyResourceHit(
          id,
          state,
          [ITEMS.hands, ITEMS["stone-axe"], ITEMS["stone-pickaxe"]][i++ % 3],
        )!;
        state = result.mutation;
        total += result.reward;
      }
      expect(state?.removed).toBe(true);
      expect(total).toBe(kind === "tree" ? 30 : 24);
      expect(applyResourceHit(id, state, ITEMS.hands)).toBeNull();
    },
  );
  it("limits held attacks, tool-switch bypass and catch-up bursts", () => {
    const cooldown = new AttackCooldown();
    let hits = 0;
    for (let i = 0; i < 384; i++)
      if (cooldown.tryAttack(i / 240, ITEMS["stone-axe"])) hits++;
    expect(hits).toBe(3);
    expect(cooldown.tryAttack(1.6, ITEMS.hands)).toBe(false);
    expect(cooldown.tryAttack(20, ITEMS.hands)).toBe(true);
    expect(cooldown.tryAttack(20, ITEMS["stone-axe"])).toBe(false);
  });
});

describe("versioned IndexedDB sparse world saves", () => {
  let repository: IndexedDBMutationRepository,
    store: WorldMutationStore,
    name: string;
  beforeEach(async () => {
    name = `terra-gathering-test-${databaseIndex++}`;
    repository = await IndexedDBMutationRepository.open(name);
    store = new WorldMutationStore(repository, 60_000);
    await store.loadSeed("alpha", defaultConfig);
  });
  afterEach(async () => {
    await store.flush();
    store.dispose();
  });
  it("commits damage, rewards and selection atomically and reloads them in a fresh connection", async () => {
    const result = applyResourceHit(
      address("alpha"),
      undefined,
      ITEMS["stone-axe"],
    )!;
    store.commitHit(result.mutation, result.material, result.reward);
    store.selectSlot(1);
    await store.flush();
    const reloadedRepository = await IndexedDBMutationRepository.open(name),
      reloaded = new WorldMutationStore(reloadedRepository, 60_000);
    await reloaded.loadSeed("alpha", defaultConfig);
    expect(reloaded.get(result.mutation.id)?.health).toBe(80);
    expect(reloaded.resources.wood).toBe(10);
    expect(reloaded.selectedSlot).toBe(1);
    expect(reloaded.snapshot().mutations).toHaveLength(1);
    expect(reloaded.loadout).toEqual(store.loadout);
    reloaded.dispose();
  });
  it("flushes before switching seeds and isolates mutations and quantities", async () => {
    const a = applyResourceHit(
      address("alpha"),
      undefined,
      ITEMS["stone-axe"],
    )!;
    store.commitHit(a.mutation, a.material, a.reward);
    await store.loadSeed("beta", defaultConfig);
    expect(store.mutations.size).toBe(0);
    expect(store.resources.wood).toBe(0);
    const b = applyResourceHit(
      address("beta", "rock"),
      undefined,
      ITEMS["stone-pickaxe"],
    )!;
    store.commitHit(b.mutation, b.material, b.reward);
    await store.loadSeed("alpha", defaultConfig);
    expect(store.resources).toEqual({ wood: 10, stone: 0, fiber: 0 });
    expect(store.get(a.mutation.id)?.health).toBe(80);
  });
  it("resets only the current seed and leaves unrelated worlds intact", async () => {
    const a = applyResourceHit(
      address("alpha"),
      undefined,
      ITEMS["stone-axe"],
    )!;
    store.commitHit(a.mutation, a.material, a.reward);
    await store.loadSeed("beta", defaultConfig);
    const b = applyResourceHit(address("beta"), undefined, ITEMS.hands)!;
    store.commitHit(b.mutation, b.material, b.reward);
    await store.resetCurrentWorld();
    expect(store.mutations.size).toBe(0);
    expect(store.resources.wood).toBe(0);
    expect(await repository.load("beta")).toMatchObject({
      generation: { version: 1 },
      mutations: [],
    });
    await store.loadSeed("alpha", defaultConfig);
    expect(store.resources.wood).toBe(10);
  });
  it("coalesces multiple changes into one database write and never stores untouched terrain", async () => {
    const save = vi.spyOn(repository, "save");
    expect(await repository.load("alpha")).toMatchObject({
      generation: { version: 1 },
      mutations: [],
    });
    store.selectSlot(1);
    store.selectSlot(2);
    store.grantDeveloperLoadout();
    const hit = applyResourceHit(address("alpha"), undefined, ITEMS.hands)!;
    store.commitHit(hit.mutation, hit.material, hit.reward);
    await store.flush();
    expect(save).toHaveBeenCalledOnce();
    const data = save.mock.calls[0][0];
    expect(data.mutations).toHaveLength(1);
    expect(data).not.toHaveProperty("terrain");
    expect(data).not.toHaveProperty("chunks");
  });
  it("handles incompatible saves and sanitizes invalid quantities and items", () => {
    expect(readSave({ version: 999, seed: "alpha" }, "alpha")).toMatchObject({
      incompatible: true,
      data: { inventory: { slots: Array(40).fill(null) } },
    });
    const parsed = readSave(
      {
        version: 1,
        seed: "alpha",
        resources: { wood: -4, stone: NaN },
        loadout: ["__proto__", "hands", null, null, null, null],
        selectedSlot: 100,
        mutations: [{ id: "invalid" }],
      },
      "alpha",
    );
    expect(parsed.data.inventory.slots.every((item) => item === null)).toBe(
      true,
    );
    expect(parsed.data.selectedSlot).toBe(5);
    expect(parsed.data.inventory.slots[30]).toBeNull();
    expect(parsed.data.mutations).toEqual([]);
  });
  it("rejects cross-world mutation commits", () => {
    const hit = applyResourceHit(address("beta"), undefined, ITEMS.hands)!;
    expect(() =>
      store.commitHit(hit.mutation, hit.material, hit.reward),
    ).toThrow("different or unloaded world");
  });
  it("keeps an unsaved mutation in memory after a failed write and can retry it", async () => {
    const hit = applyResourceHit(address("alpha"), undefined, ITEMS.hands)!;
    const save = vi.spyOn(repository, "save").mockImplementation(() => {
      throw new Error("quota");
    });
    store.commitHit(hit.mutation, hit.material, hit.reward);
    await expect(store.flush()).rejects.toThrow("quota");
    expect(store.status).toBe("Save failed");
    expect(store.resources.wood).toBe(3);
    expect(store.get(hit.mutation.id)?.health).toBe(108);
    save.mockRestore();
    await store.flush();
    expect(store.status).toBe("Progress saved");
    expect(
      (
        (await repository.load("alpha")) as {
          inventory: { slots: { itemId: string; quantity: number }[] };
        }
      ).inventory.slots
        .filter(Boolean)
        .find((item) => item.itemId === "wood")?.quantity,
    ).toBe(3);
    save.mockRestore();
  });
  it("rejects a late load response after a newer seed has been selected", async () => {
    let releaseSlow!: (value: unknown) => void;
    const load = vi.spyOn(repository, "load").mockImplementation((seed) =>
      seed === "slow"
        ? new Promise((resolve) => {
            releaseSlow = resolve;
          })
        : Promise.resolve(undefined),
    );
    const slow = store.loadSeed("slow", defaultConfig);
    await Promise.resolve();
    expect(await store.loadSeed("fast", defaultConfig)).toBe(true);
    releaseSlow(undefined);
    expect(await slow).toBe(false);
    expect(store.seed).toBe("fast");
    load.mockRestore();
  });
  it("retains generator metadata and permits retry when reset persistence fails", async () => {
    const save = vi
      .spyOn(repository, "save")
      .mockRejectedValue(new Error("quota"));
    const hit = applyResourceHit(address("alpha"), undefined, ITEMS.hands)!;
    store.commitHit(hit.mutation, hit.material, hit.reward);
    await expect(store.flush()).rejects.toThrow("quota");
    await expect(store.resetCurrentWorld()).rejects.toThrow("quota");
    expect(store.ready).toBe(true);
    save.mockRestore();
    await store.flush();
    expect(store.resources.wood).toBe(0);
    expect(
      ((await repository.load("alpha")) as { generation: { version: number } })
        .generation.version,
    ).toBe(1);
  });
});

describe("instanced resources, physical occlusion and gathering lifecycle", () => {
  let physics: PhysicsWorld,
    terrainPhysics: TerrainPhysicsManager,
    store: WorldMutationStore;
  let assets: DetailResources,
    material: THREE.MeshStandardNodeMaterial,
    chunk: TerrainChunk,
    data: ChunkData;
  let exclude: RAPIER.Collider,
    camera: THREE.PerspectiveCamera,
    targeting: ResourceTargeting;
  const seed = "fixture",
    config = {
      ...defaultConfig,
      seed,
      amplitude: 0,
      seaLevel: -10,
      resolution: 4,
      vegetationDensity: 0,
    };
  beforeEach(async () => {
    store = new WorldMutationStore(
      await IndexedDBMutationRepository.open(
        `terra-fixture-${databaseIndex++}`,
      ),
      60_000,
    );
    await store.loadSeed(seed, defaultConfig);
    store.grantDeveloperLoadout();
    data = new TerrainGenerator(config).generateChunk(0, 0);
    data.details = [
      {
        kind: "tree",
        spawnIndex: 11,
        x: 10,
        y: 0,
        z: 10,
        scale: 1,
        rotation: 0,
        tint: 0.5,
      },
      {
        kind: "tree",
        spawnIndex: 15,
        x: 15,
        y: 0,
        z: 10,
        scale: 1,
        rotation: 0,
        tint: 0.5,
      },
      {
        kind: "rock",
        spawnIndex: 19,
        x: 20,
        y: 0,
        z: 10,
        scale: 1,
        rotation: 0,
        tint: 0.5,
      },
      {
        kind: "bush",
        spawnIndex: 23,
        x: 25,
        y: 0,
        z: 10,
        scale: 1,
        rotation: 0,
        tint: 0.5,
      },
    ];
    physics = await PhysicsWorld.create();
    terrainPhysics = new TerrainPhysicsManager(physics, config, (id) =>
      store.isRemoved(id),
    );
    assets = new DetailResources();
    material = new THREE.MeshStandardNodeMaterial();
    chunk = new TerrainChunk(data, 0, 0, 128, material, assets, seed, (id) =>
      store.isRemoved(id),
    );
    terrainPhysics.add("0,0", data, 0, 0);
    exclude = physics.world.createCollider(
      RAPIER.ColliderDesc.ball(0.1)
        .setTranslation(0, 1000, 0)
        .setCollisionGroups(groups(Layers.player)),
    );
    physics.world.step();
    camera = new THREE.PerspectiveCamera();
    camera.position.set(10, 1.6, 13);
    camera.lookAt(10, 1.6, 10);
    targeting = new ResourceTargeting(
      camera,
      physics,
      terrainPhysics,
      new Map([["0,0", chunk]]),
      () => 128,
    );
  });
  afterEach(async () => {
    await store.flush();
    store.dispose();
    chunk.dispose();
    assets.dispose();
    material.dispose();
    terrainPhysics.dispose();
    physics.dispose();
  });
  it("resolves raycast instance IDs and keeps population-independent instancing", () => {
    targeting.update(exclude);
    expect(targeting.target?.resource.id).toBe(
      resourceId(seed, "tree", 0, 0, 11),
    );
    expect(targeting.target?.distance).toBeLessThanOrEqual(3);
    expect(
      chunk.resourceMeshes.every((mesh) => mesh.instanceMatrix.count > 1000),
    ).toBe(true);
    const treeMesh = chunk.resourceMeshes[0],
      trunkMesh = chunk.resourceMeshes[1];
    expect(chunk.resolveInstance(treeMesh, 0)?.id).toBe(
      chunk.resolveInstance(trunkMesh, 0)?.id,
    );
  });
  it.each([Layers.obstacle, Layers.terrain, Layers.interactable])(
    "blocks harvesting through collision layer %s",
    (layer) => {
      physics.world.createCollider(
        RAPIER.ColliderDesc.cuboid(1, 1, 0.1)
          .setTranslation(10, 1, 12)
          .setCollisionGroups(groups(layer)),
      );
      physics.world.step();
      targeting.update(exclude);
      expect(targeting.target).toBeNull();
    },
  );
  it("does not target resources beyond three meters", () => {
    camera.position.z = 14.5;
    camera.lookAt(10, 1.6, 10);
    targeting.update(exclude);
    expect(targeting.target).toBeNull();
  });
  it("hides only the destroyed instance and persists absence through chunk re-creation", async () => {
    const id = resourceId(seed, "tree", 0, 0, 11),
      before = physics.colliderCount;
    let previous: ResourceMutation | undefined;
    for (let i = 0; i < 3; i++) {
      const hit = applyResourceHit(
        { id, kind: "tree", chunkX: 0, chunkZ: 0 },
        previous,
        ITEMS["stone-axe"],
      )!;
      store.commitHit(hit.mutation, hit.material, hit.reward);
      previous = hit.mutation;
    }
    chunk.hideResource(id);
    terrainPhysics.removeResource(id);
    physics.world.step();
    expect(physics.colliderCount).toBe(before - 1);
    const matrix = new THREE.Matrix4();
    chunk.resourceMeshes[0].getMatrixAt(0, matrix);
    expect(matrix.determinant()).toBe(0);
    expect(chunk.resourceMeshes[0].count).toBe(2);
    expect(chunk.resolveInstance(chunk.resourceMeshes[0], 1)?.id).toBe(
      resourceId(seed, "tree", 0, 0, 15),
    );
    await store.flush();
    chunk.dispose();
    terrainPhysics.remove("0,0");
    chunk = new TerrainChunk(data, 0, 0, 128, material, assets, seed, (value) =>
      store.isRemoved(value),
    );
    terrainPhysics.add("0,0", data, 0, 0);
    physics.world.step();
    expect(chunk.resourceInstances.has(id)).toBe(false);
    expect(chunk.resourceMeshes[0].count).toBe(1);
    expect(physics.colliderCount).toBe(before - 1);
    await store.resetCurrentWorld();
    chunk.dispose();
    terrainPhysics.remove("0,0");
    chunk = new TerrainChunk(data, 0, 0, 128, material, assets, seed, (value) =>
      store.isRemoved(value),
    );
    terrainPhysics.add("0,0", data, 0, 0);
    physics.world.step();
    expect(chunk.resourceInstances.has(id)).toBe(true);
    expect(chunk.resourceMeshes[0].count).toBe(2);
    expect(physics.colliderCount).toBe(before);
  });
  it("runs the complete held harvesting loop without double rewards after depletion", () => {
    const feedback: HarvestFeedback = {
      hit: vi.fn(),
      destroy: vi.fn(),
      update: vi.fn(),
      clear: vi.fn(),
      dropChunk: vi.fn(),
    };
    const system = new GatheringSystem(
      store,
      targeting,
      terrainPhysics,
      feedback,
      (target) => camera.getWorldDirection(target),
    );
    system.update(0, 1 / 60, true, true, exclude);
    expect(store.resources.wood).toBe(3);
    store.selectSlot(1);
    system.update(0.1, 1 / 60, true, true, exclude);
    expect(store.resources.wood).toBe(3);
    system.update(0.65, 1 / 60, true, true, exclude);
    system.update(1.2, 1 / 60, true, true, exclude);
    system.update(1.75, 1 / 60, true, true, exclude);
    expect(store.resources.wood).toBe(30);
    expect(feedback.destroy).toHaveBeenCalledOnce();
    system.update(2.4, 1 / 60, true, true, exclude);
    expect(store.resources.wood).toBe(30);
  });
  it("harvests rocks with the pickaxe and removes their physical collider", () => {
    camera.position.set(20, 1.6, 13);
    camera.lookAt(20, 0.6, 10);
    store.selectSlot(2);
    const feedback: HarvestFeedback = {
      hit: vi.fn(),
      destroy: vi.fn(),
      update: vi.fn(),
      clear: vi.fn(),
      dropChunk: vi.fn(),
    };
    const system = new GatheringSystem(
      store,
      targeting,
      terrainPhysics,
      feedback,
      (target) => camera.getWorldDirection(target),
    );
    const before = physics.colliderCount;
    for (const time of [0, 0.6, 1.2])
      system.update(time, 1 / 60, true, true, exclude);
    expect(store.resources.stone).toBe(24);
    expect(physics.colliderCount).toBe(before - 1);
    expect(feedback.destroy).toHaveBeenCalledOnce();
  });
  it("does not harvest while suspended and restores hit poses after their reaction", () => {
    const effects = new HarvestEffects(new THREE.Scene(), assets),
      system = new GatheringSystem(
        store,
        targeting,
        terrainPhysics,
        effects,
        (target) => camera.getWorldDirection(target),
      );
    system.update(0, 1 / 60, true, false, exclude);
    expect(store.mutations.size).toBe(0);
    targeting.update(exclude);
    const target = targeting.target!,
      original = new THREE.Matrix4(),
      reacted = new THREE.Matrix4();
    chunk.resourceMeshes[1].getMatrixAt(0, original);
    effects.hit(target, 0);
    effects.update(0.1, 0.1);
    chunk.resourceMeshes[1].getMatrixAt(0, reacted);
    expect(reacted.equals(original)).toBe(false);
    effects.update(0.4, 0.1);
    chunk.resourceMeshes[1].getMatrixAt(0, reacted);
    expect(reacted.equals(original)).toBe(true);
    effects.dispose();
  });
  it("harvests a real instanced bush with hands and retains its removal", async () => {
    camera.position.set(25, 1.6, 13);
    camera.lookAt(25, 0.5, 10);
    const feedback: HarvestFeedback = {
      hit: vi.fn(),
      destroy: vi.fn(),
      update: vi.fn(),
      clear: vi.fn(),
      dropChunk: vi.fn(),
    };
    const system = new GatheringSystem(
      store,
      targeting,
      terrainPhysics,
      feedback,
      (target) => camera.getWorldDirection(target),
    );
    system.update(0, 1 / 60, true, true, exclude);
    system.update(0.65, 1 / 60, true, true, exclude);
    const id = resourceId(seed, "bush", 0, 0, 23);
    expect(store.resources.fiber).toBe(10);
    expect(store.isRemoved(id)).toBe(true);
    expect(feedback.destroy).toHaveBeenCalledOnce();
    await store.flush();
    chunk.dispose();
    chunk = new TerrainChunk(data, 0, 0, 128, material, assets, seed, (value) =>
      store.isRemoved(value),
    );
    expect(chunk.resourceInstances.has(id)).toBe(false);
  });
  it("bounds destruction effects and removes temporary trees after their animation", () => {
    const effects = new HarvestEffects(new THREE.Scene(), assets);
    targeting.update(exclude);
    const target = targeting.target!;
    for (let i = 0; i < 20; i++)
      effects.destroy(target, new THREE.Vector3(0, 0, -1), 0);
    expect(effects.group.children).toHaveLength(9);
    expect(
      effects.group.children.slice(0, 8).some((child) => child.visible),
    ).toBe(true);
    effects.update(3, 0.05);
    expect(
      effects.group.children.slice(0, 8).every((child) => !child.visible),
    ).toBe(true);
    const debris = effects.group.children[8] as THREE.InstancedMesh;
    expect(debris.count).toBe(128);
    expect(debris.instanceMatrix.count).toBe(1024);
    effects.dispose();
  });
});
