import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import * as THREE from "three/webgpu";
import RAPIER from "@dimforge/rapier3d-compat";
import {
  WorldMutationStore,
  IndexedDBMutationRepository,
} from "../src/persistence/WorldMutationStore";
import { BuildingRenderer } from "../src/building/BuildingRenderer";
import { BuildingService } from "../src/building/BuildingService";
import { InventoryService } from "../src/inventory/InventoryService";
import { BuildingPhysics } from "../src/building/BuildingPhysics";
import { PhysicsWorld } from "../src/physics/PhysicsWorld";
import { InteractionSystem } from "../src/interaction/InteractionSystem";

it("renders an oriented arrow instead of a bag, retains it when full, then collects once", async () => {
  const store = new WorldMutationStore(
    await IndexedDBMutationRepository.open(
      `world-arrows-${crypto.randomUUID()}`,
    ),
    60000,
  );
  const renderer = new BuildingRenderer(new THREE.Scene());
  try {
    await store.loadSeed("world-arrows");
    const id = store.buildings.createItemLoot(
      [0, 1, -2],
      "stone-arrow",
      1,
      [0, 0, -10],
    );
    renderer.rebuild([...store.buildings.pieces.values()]);
    expect(renderer.batches.get("loot-bag")!.ids).not.toContain(id);
    const arrows = renderer.group.getObjectByName(
      "world-arrow-pickups",
    ) as THREE.InstancedMesh;
    expect(arrows.count).toBe(1);
    expect(arrows.visible).toBe(true);
    expect(store.buildings.get(id)!.arrowPickup!.direction).toEqual([0, 0, -1]);
    store.inventory.add("stone-axe", 36);
    expect(store.buildings.quickTransfer(id, "container", 0).ok).toBe(false);
    expect(store.buildings.get(id)).toBeDefined();
    expect(store.buildings.quickTransfer(id, "player", 0).ok).toBe(false);
    expect(store.inventory.drop(0, 1, store.inventory.get(0)!.uid).ok).toBe(
      true,
    );
    await store.flush();
    await store.loadSeed("world-arrows");
    expect(store.buildings.get(id)!.arrowPickup!.direction).toEqual([0, 0, -1]);
    const publicPiece = structuredClone(store.buildings.get(id)!);
    delete publicPiece.container;
    const remote = new BuildingService(new InventoryService());
    remote.restore({ nextId: 2, pieces: [publicPiece] }, "world-arrows");
    expect(remote.get(id)?.arrowPickup).toBeDefined();
    expect(store.buildings.quickTransfer(id, "container", 0).ok).toBe(true);
    expect(store.inventory.count("stone-arrow")).toBe(1);
    expect(store.buildings.get(id)).toBeUndefined();
    expect(store.buildings.quickTransfer(id, "container", 0).ok).toBe(false);
    renderer.rebuild([...store.buildings.pieces.values()]);
    expect(arrows.count).toBe(0);
    await store.flush();
    await store.loadSeed("world-arrows");
    expect(store.buildings.get(id)).toBeUndefined();
  } finally {
    renderer.dispose();
    store.dispose();
  }
});

it("exposes a non-blocking pickup sensor and collects through the existing E interaction", async () => {
  const physics = await PhysicsWorld.create();
  const inventory = new InventoryService(),
    buildings = new BuildingService(inventory);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1, 0);
  const interaction = new InteractionSystem(physics, camera);
  const geometry = new BuildingPhysics(physics, buildings, interaction);
  const player = physics.world.createCollider(
    RAPIER.ColliderDesc.ball(0.2).setTranslation(5, 2, 5),
  );
  try {
    const id = buildings.createItemLoot(
      [0, 1, -2],
      "wooden-arrow",
      1,
      [0, 0, -1],
    );
    geometry.reconcile([...buildings.pieces.values()]);
    expect(geometry.active.get(id)![0].isSensor()).toBe(true);
    expect(geometry.poses(buildings.get(id)!)).toHaveLength(0);
    geometry.onInteract = (key) => {
      expect(buildings.quickTransfer(key, "container", 0).ok).toBe(true);
    };
    physics.world.step();
    interaction.update(player);
    expect(interaction.current?.prompt).toBe("Pick up Wooden Arrow");
    interaction.interact();
    expect(inventory.count("wooden-arrow")).toBe(1);
    geometry.reconcile([]);
    expect(interaction.targets.size).toBe(0);
  } finally {
    geometry.clear();
    physics.dispose();
  }
});
