import { defaultConfig as worldDefaults } from "../src/world/types";
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import {
  InstancedMesh as importThreeInstancedMesh,
  Scene,
  PerspectiveCamera,
  Vector3,
} from "three/webgpu";
import { BuildingService } from "../src/building/BuildingService";
import {
  buildingRegistry,
  type BuildingType,
  type Vec3,
} from "../src/building/BuildingRegistry";
import {
  snapMatches,
  snapPlacement,
  worldPoint,
} from "../src/building/BuildingSnapping";
import {
  BuildingPhysics,
  terrainPlacementCheck,
  rotation,
} from "../src/building/BuildingPhysics";
import { BuildingWorld } from "../src/building/BuildingWorld";
import { BuildingRenderer } from "../src/building/BuildingRenderer";
import { supportedStructures } from "../src/building/StructureGraph";
import type {
  BuildingPlacement,
  PlacedBuilding,
} from "../src/building/BuildingTypes";
import {
  InventoryService,
  emptyInventory,
  makeItem,
  CURSOR_SLOT,
} from "../src/inventory/InventoryService";
import { CraftingService } from "../src/crafting/CraftingService";
import {
  PhysicsWorld,
  groups,
  Layers,
  FIXED_DT,
  PLAYER_QUERY,
} from "../src/physics/PhysicsWorld";
import {
  PlayerController,
  type MovementInput,
} from "../src/player/PlayerController";
import { InteractionSystem } from "../src/interaction/InteractionSystem";
import {
  IndexedDBMutationRepository,
  WorldMutationStore,
  SAVE_VERSION,
} from "../src/persistence/WorldMutationStore";
import { seededRandom } from "../src/utils/SeededRandom";
const defaultConfig = { ...worldDefaults, generatorVersion: 1 as const };
const ready = () => ({ ok: true });
const ground = (
  type: BuildingType = "foundation",
  position: Vec3 = [10, 0.18, 10],
): BuildingPlacement => ({
  type,
  position,
  yaw: 0,
  grounded: true,
  supportIds: [],
});
const record = (placement: BuildingPlacement, id: string): PlacedBuilding => ({
  ...placement,
  id,
  health: 200,
  doorOpen: false,
  lit: false,
});
const setup = () => {
  const inventory = new InventoryService();
  inventory.add("wood", 2000);
  inventory.add("wooden-storage-box", 3);
  inventory.add("campfire", 3);
  const service = new BuildingService(inventory);
  service.restore(null, "building-test");
  const place = (p: BuildingPlacement) => {
    const result = service.place(p, ready);
    expect(result.ok, result.error).toBe(true);
    return service.get(result.id!)!;
  };
  const attach = (
    type: BuildingType,
    parent: PlacedBuilding,
    socket: string,
    turn = 0,
  ) => place(snapPlacement(buildingRegistry.get(type)!, parent, socket, turn)!);
  return { inventory, service, place, attach };
};
describe("authored placement, snapping and support transactions", () => {
  it("accepts dry level terrain and refuses steep, buried, floating and uneven foundations", () => {
    const p = ground();
    expect(
      terrainPlacementCheck(p, [
        { height: 0, normalY: 1 },
        { height: 0.1, normalY: 0.98 },
      ]).ok,
    ).toBe(true);
    for (const samples of [
      [],
      [{ height: 0, normalY: 0.8 }],
      [{ height: 0.3, normalY: 1 }],
      [{ height: -5, normalY: 1 }],
      [
        { height: 0, normalY: 1 },
        { height: 1, normalY: 1 },
      ],
    ])
      expect(terrainPlacementCheck(p, samples).ok).toBe(false);
    expect(
      terrainPlacementCheck(ground("campfire", [10, 0.01, 10]), [
        { height: 0, normalY: 1 },
      ]).ok,
    ).toBe(true);
    expect(
      terrainPlacementCheck(ground("campfire"), [
        { height: 0, normalY: 1 },
        { height: 0.3, normalY: 1 },
      ]).ok,
    ).toBe(false);
  });
  it.each([0, Math.PI / 2, Math.PI, Math.PI * 1.5])(
    "snaps squares and equilateral triangles exactly at rotated edges (%s)",
    (yaw) => {
      const p = record({ ...ground(), yaw }, "root");
      for (const type of ["foundation", "triangle-foundation"] as const)
        for (let edge = 0; edge < 4; edge++)
          for (let turn = 0; turn < (type === "foundation" ? 4 : 3); turn++) {
            const child = snapPlacement(
              buildingRegistry.get(type)!,
              p,
              `edge-${edge}`,
              turn,
            )!;
            expect(snapMatches(child, p)).toBe(true);
            expect(
              Math.hypot(
                child.position[0] - p.position[0],
                child.position[2] - p.position[2],
              ),
            ).toBeCloseTo(
              type === "foundation" ? 3 : 1.5 + Math.sqrt(3) / 2,
              5,
            );
            expect(
              snapPlacement(
                buildingRegistry.get(type)!,
                p,
                `edge-${edge}`,
                turn + (type === "foundation" ? 4 : 3),
              ),
            ).toEqual(child);
          }
    },
  );
  it("builds explicit wall, doorway, door, roof, pillar, stairs and upper floor connections", () => {
    const { service, place, attach } = setup(),
      root = place(ground());
    const wall = attach("wall", root, "edge-0-wall"),
      doorway = attach("doorway", root, "edge-2-wall");
    expect(wall.position).toEqual([10, 0.18, 8.5]);
    expect(doorway.position).toEqual([10, 0.18, 11.5]);
    const door = attach("door", doorway, "opening"),
      roof = attach("roof", wall, "top");
    expect(door.position).toEqual(doorway.position);
    expect(roof.position).toEqual([10, 3.18, 10]);
    const pillar = attach("pillar", root, "corner-0"),
      upper = attach("floor", pillar, "top");
    expect(upper.position[1]).toBe(3.18);
    const stairs = attach("stairs", root, "edge-1-deck"),
      landing = attach("floor", stairs, "landing");
    expect(landing.position[1]).toBe(3.18);
    for (const p of service.pieces.values())
      expect(service.isSupported(p.id)).toBe(true);
    expect(
      snapPlacement(buildingRegistry.get("door")!, root, "edge-0-wall"),
    ).toBeNull();
  });
  it("rejects detached or tampered anchors and non-finite transforms without charging", () => {
    const { inventory, service, place } = setup(),
      root = place(ground());
    const before = inventory.snapshot(),
      p = snapPlacement(buildingRegistry.get("wall")!, root, "edge-0-wall")!;
    for (const bad of [
      { ...p, position: [12, 0.18, 8.5] as Vec3 },
      { ...p, supportIds: [] },
      { ...p, foundationDepth: Infinity },
      { ...p, foundationDepth: 3 },
      { ...p, yaw: NaN },
      { ...ground("floor"), grounded: false },
    ])
      expect(service.place(bad, ready).ok).toBe(false);
    expect(inventory.snapshot()).toEqual(before);
  });
  it("charges exact configurable costs once across rapid identical clicks, and never charges rejected placement", () => {
    const { service, inventory } = setup(),
      before = inventory.count("wood"),
      p = ground();
    expect(service.place(p, () => ({ ok: false, error: "blocked" })).ok).toBe(
      false,
    );
    expect(inventory.count("wood")).toBe(before);
    expect(service.place(p, ready).ok).toBe(true);
    for (let i = 0; i < 50; i++) expect(service.place(p, ready).ok).toBe(false);
    expect(inventory.count("wood")).toBe(before - 30);
    expect(service.pieces.size).toBe(1);
    const empty = new BuildingService(new InventoryService());
    expect(empty.place(ground(), ready).ok).toBe(false);
    expect(empty.pieces.size).toBe(0);
  });
  it("respects crafting reservations while consuming building resources", () => {
    const inv = new InventoryService();
    inv.add("wood", 200);
    const craft = new CraftingService(inv),
      service = new BuildingService(inv);
    expect(craft.enqueue("wooden-storage-box", 1, Date.now()).ok).toBe(true);
    expect(service.place(ground(), ready).ok).toBe(false);
    expect(inv.count("wood")).toBe(200);
    inv.add("wood", 40);
    expect(service.place(ground(), ready).ok).toBe(true);
    expect(inv.count("wood")).toBe(210);
  });
  it("roots graph traversal in terrain, rejects isolated cycles and retains alternate supported paths", () => {
    const root = record(ground(), "root"),
      wall = record(
        { ...ground("wall"), grounded: false, supportIds: ["root"] },
        "wall",
      );
    const a = record(
        { ...ground("floor"), grounded: false, supportIds: ["b"] },
        "a",
      ),
      b = record({ ...a, supportIds: ["a"] }, "b");
    const alternate = record(
      { ...a, supportIds: ["wall", "root"] },
      "alternate",
    );
    const map = new Map([root, wall, a, b, alternate].map((p) => [p.id, p]));
    expect([...supportedStructures(map)].sort()).toEqual([
      "alternate",
      "root",
      "wall",
    ]);
    expect([...supportedStructures(map, new Set(["wall"]))].sort()).toEqual([
      "alternate",
      "root",
    ]);
  });
  it("demolishes a confirmed root and its dependent chain, refunding only the deliberately selected piece", () => {
    const { service, inventory, place, attach } = setup(),
      root = place(ground()),
      frame = attach("doorway", root, "edge-0-wall");
    attach("door", frame, "opening");
    attach("roof", frame, "top");
    const untouched = place(ground("foundation", [25, 0.18, 10])),
      removed = vi.fn();
    service.onRemoved = removed;
    const before = inventory.count("wood");
    expect(service.demolish(root.id, false).ok).toBe(false);
    expect(service.demolish(root.id, true)).toMatchObject({
      ok: true,
      removed: 4,
    });
    expect(inventory.count("wood")).toBe(before + 15);
    expect(service.pieces.size).toBe(1);
    expect(service.get(untouched.id)).toBeDefined();
    expect(removed).toHaveBeenCalledOnce();
    expect(service.demolish(root.id, true).ok).toBe(false);
    expect(inventory.count("wood")).toBe(before + 15);
  });
  it("rejects demolition if the complete refund cannot fit, preserving both structures and inventory", () => {
    const { service, inventory, place } = setup(),
      root = place(ground());
    const full = emptyInventory();
    for (let i = 0; i < 36; i++) full.slots[i] = makeItem(full, "stone-axe", 1);
    inventory.restore(full);
    expect(service.demolish(root.id, true).ok).toBe(false);
    expect(service.get(root.id)).toBeDefined();
    expect(inventory.snapshot()).toEqual(full);
  });
});
describe("real Rapier building geometry and player collisions", () => {
  let physics: PhysicsWorld,
    player: PlayerController,
    buildings: BuildingPhysics,
    service: BuildingService;
  beforeEach(async () => {
    physics = await PhysicsWorld.create();
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(100, 0.1, 100)
        .setTranslation(0, -0.1, 0)
        .setCollisionGroups(groups(Layers.terrain)),
    );
    player = new PlayerController(physics, { hasSupport: () => true });
    player.teleport(20, 0.1, 20);
    service = setup().service;
    buildings = new BuildingPhysics(physics, service);
    physics.world.step();
  });
  afterEach(() => {
    buildings.clear();
    player.dispose();
    physics.dispose();
  });
  const put = (p: BuildingPlacement) => {
    const result = service.place(p, () =>
      buildings.validate(p, player.collider),
    );
    expect(result.ok, result.error).toBe(true);
    buildings.reconcile([...service.pieces.values()]);
    return service.get(result.id!)!;
  };
  const attach = (type: BuildingType, parent: PlacedBuilding, socket: string) =>
    put(snapPlacement(buildingRegistry.get(type)!, parent, socket)!);
  const idle: MovementInput = {
    x: 0,
    z: 0,
    jump: false,
    sprint: false,
    crouch: false,
  };
  const run = (n: number, input = idle) => {
    for (let i = 0; i < n; i++)
      physics.advance(
        FIXED_DT,
        (dt) => player.step(dt, input, 0),
        () => player.afterStep(),
      );
  };
  it("rejects player, generated obstacle and other building overlap", () => {
    player.teleport(10, 0.1, 10);
    expect(buildings.validate(ground(), player.collider).ok).toBe(false);
    player.teleport(20, 0.1, 20);
    const tree = physics.world.createCollider(
      RAPIER.ColliderDesc.cylinder(2, 0.4)
        .setTranslation(10, 1, 10)
        .setCollisionGroups(groups(Layers.obstacle)),
    );
    physics.world.step();
    expect(buildings.validate(ground(), player.collider).ok).toBe(false);
    physics.world.removeCollider(tree, false);
    physics.world.step();
    put(ground());
    expect(
      buildings.validate(ground("foundation", [11, 0.18, 10]), player.collider)
        .ok,
    ).toBe(false);
  });
  it("assembles all four house edges and a hipped roof with authored corner joints", () => {
    const root = put(ground()),
      walls = [0, 1, 2, 3].map((i) =>
        attach(i === 2 ? "doorway" : "wall", root, `edge-${i}-wall`),
      );
    attach("roof", walls[0], "top");
    attach("door", walls[2], "opening");
    expect(buildings.active.size).toBe(7);
    const overlapping = {
      ...snapPlacement(buildingRegistry.get("wall")!, root, "edge-0-wall")!,
      yaw: Math.PI,
    };
    expect(buildings.validate(overlapping, player.collider).ok).toBe(false);
  });
  it("adds walls and doorways beneath an existing roof without allowing real overlaps", () => {
    const root = put(ground());
    const side = attach("wall", root, "edge-1-wall");
    attach("wall", root, "edge-3-wall");
    attach("roof", side, "top");
    attach("wall", root, "edge-0-wall");
    attach("doorway", root, "edge-2-wall");
    expect(
      buildings.validate(
        snapPlacement(buildingRegistry.get("wall")!, root, "edge-2-wall")!,
        player.collider,
      ).ok,
    ).toBe(false);
  });
  it("seats an internal stair flight beneath an already built roof", () => {
    const root = put(ground()),
      side = attach("wall", root, "edge-1-wall");
    attach("wall", root, "edge-3-wall");
    attach("roof", side, "top");
    const stairs = snapPlacement(
      buildingRegistry.get("stairs")!,
      root,
      "edge-2-deck",
      4,
    )!;
    expect(stairs.position).toEqual(root.position);
    put(stairs);
  });
  it("supports triangular floors and descending stairs directly from an upper floor", () => {
    const root = put(ground()),
      wall = attach("wall", root, "edge-0-wall"),
      upper = attach("floor", wall, "top");
    const triangle = attach("triangle-floor", upper, "edge-1-deck");
    const buried = snapPlacement(
      buildingRegistry.get("stairs")!,
      root,
      "edge-2-deck",
      1,
    )!;
    expect(buildings.validate(buried, player.collider).ok).toBe(false);
    expect(triangle.position[1]).toBe(upper.position[1]);
    const down = snapPlacement(
      buildingRegistry.get("stairs")!,
      upper,
      "edge-2-deck",
      1,
    )!;
    expect(down.snap!.childSocket).toBe("top-landing");
    expect(down.position[1]).toBeCloseTo(upper.position[1] - 3);
    expect(snapMatches(down, upper)).toBe(true);
    const placed = put(down);
    expect(service.isSupported(placed.id)).toBe(true);
  });
  it("derives elevated foundation supports from terrain and persists their matching collider depth", () => {
    const p = ground("foundation", [10, 3.18, 10]);
    expect(terrainPlacementCheck(p, [{ height: 0, normalY: 1 }]).ok).toBe(true);
    expect(p.foundationDepth).toBe(3.2);
    const root = put(p),
      poses = buildings.poses(root);
    expect(poses).toHaveLength(5);
    const post = poses[1];
    expect(
      post.position.y - (post.shape as RAPIER.Cuboid).halfExtents.y,
    ).toBeCloseTo(-0.02);
    expect((post.shape as RAPIER.Cuboid).halfExtents.x).toBeCloseTo(0.11);
    const saved = service.snapshot();
    service.restore(saved, "building-test");
    expect(service.get(root.id)!.foundationDepth).toBe(3.2);
    const renderer = new BuildingRenderer(new Scene());
    renderer.rebuild([...service.pieces.values()]);
    const supports = renderer.group.children.filter(
      (o) => o instanceof importThreeInstancedMesh && o.count === 4,
    );
    expect(supports.length).toBeGreaterThan(0);
    renderer.dispose();
  });
  it("lets the player walk on a foundation and blocks its wall", () => {
    const root = put(ground());
    attach("wall", root, "edge-0-wall");
    player.teleport(10, 0.3, 10.5);
    run(60);
    expect(player.position.y).toBeCloseTo(1.105, 2);
    run(80, { ...idle, z: -1 });
    expect(player.position.z).toBeGreaterThan(8.9);
    expect(player.position.z).toBeLessThan(9.2);
  });
  it("accepts the sixty-degree authored corners of triangle foundation walls", () => {
    const root = put(ground("triangle-foundation"));
    for (let i = 0; i < 3; i++)
      attach(i === 0 ? "doorway" : "wall", root, `edge-${i}-wall`);
    expect(buildings.active.size).toBe(4);
  });
  it("preserves the doorway gap, blocks a closed door and passes through an open door", () => {
    const root = put(ground()),
      frame = attach("doorway", root, "edge-0-wall"),
      door = attach("door", frame, "opening");
    player.teleport(10, 0.3, 10.4);
    run(60);
    run(60, { ...idle, z: -1 });
    expect(player.position.z).toBeGreaterThan(8.9);
    player.teleport(10, 0.3, 10.4);
    run(30);
    expect(
      service.toggle(door.id, () =>
        buildings.validateDoorToggle(door, player.collider),
      ).ok,
    ).toBe(true);
    buildings.animateDoor(door, 1);
    physics.world.step();
    run(75, { ...idle, z: -1 });
    expect(player.position.z).toBeLessThan(7.5);
  });
  it("checks the swept door arc for players and placed storage", () => {
    const root = put(ground()),
      frame = attach("doorway", root, "edge-0-wall"),
      door = attach("door", frame, "opening");
    player.teleport(9.45, 0.18, 8.0);
    expect(buildings.validateDoorToggle(door, player.collider).ok).toBe(false);
    player.teleport(20, 0.1, 20);
    put(ground("storage-box", [9.2, 0.01, 7.5]));
    expect(buildings.validateDoorToggle(door, player.collider).ok).toBe(false);
  });
  it("climbs twelve actual 25 cm treads and reaches the upper landing without jumping", () => {
    const root = put(ground()),
      stair = attach("stairs", root, "edge-0-deck");
    attach("floor", stair, "landing");
    player.teleport(10, 0.3, 10.5);
    run(50);
    let maxY = player.position.y;
    for (let i = 0; i < 180; i++) {
      run(1, { ...idle, z: -1 });
      maxY = Math.max(maxY, player.position.y);
    }
    expect(maxY, JSON.stringify(player.position)).toBeGreaterThan(4);
    expect(player.position.z).toBeLessThan(5.7);
  });
  it("recreates colliders once on reloading relevant structures and cleans interaction targets", () => {
    const root = put(ground()),
      frame = attach("doorway", root, "edge-0-wall");
    attach("door", frame, "opening");
    const count = physics.colliderCount;
    for (let i = 0; i < 10; i++)
      buildings.reconcile([...service.pieces.values()]);
    expect(physics.colliderCount).toBe(count);
    buildings.reconcile([]);
    expect(buildings.active.size).toBe(0);
    expect(buildings.colliderOwners.size).toBe(0);
    buildings.reconcile([...service.pieces.values()]);
    expect(physics.colliderCount).toBe(count);
  });
});
describe("persistent containers and coherent world transactions", () => {
  it("removes looted death bags from the world and save, while keeping ordinary empty storage", () => {
    const inventory = new InventoryService(),
      service = new BuildingService(inventory);
    service.restore(null, "loot-cleanup");
    inventory.add("wood", 5);
    inventory.add("stone-axe", 1);
    const loot = inventory.snapshot(),
      tool = loot.slots[1]!;
    tool.durability = 17;
    tool.metadata = { owner: "survivor" };
    inventory.restore({ ...emptyInventory(), nextId: loot.nextId });
    const id = service.createLoot([0, 0, 0], loot),
      removed = vi.fn();
    service.onRemoved = removed;
    expect(service.quickTransfer(id, "container", 0).ok).toBe(true);
    expect(service.get(id)).toBeDefined();
    expect(removed).not.toHaveBeenCalled();
    expect(service.quickTransfer(id, "container", 1).ok).toBe(true);
    expect(service.get(id)).toBeUndefined();
    expect(service.nearby(0, 0, 2)).toEqual([]);
    expect(removed).toHaveBeenCalledOnce();
    expect(inventory.slots.find((a) => a?.uid === tool.uid)).toEqual(tool);
    const oldEmpty = service.createLoot([3, 0, 0], emptyInventory()),
      crate = service.createDungeonCrate([5, 0, 0], {});
    expect(service.removeEmptyLootBag(crate)).toBe(false);
    const saved = service.snapshot();
    expect(saved.pieces.some((p) => p.id === id)).toBe(false);
    const reloaded = new BuildingService(inventory);
    reloaded.restore(saved, "loot-cleanup");
    expect(reloaded.get(oldEmpty)).toBeUndefined();
    expect(reloaded.get(crate)?.type).toBe("storage-box");
  });
  it("keeps the last stack returnable on the cursor when the pack is full", () => {
    const inventory = new InventoryService(),
      service = new BuildingService(inventory);
    service.restore(null, "loot-cursor");
    inventory.add("stone-axe", 36);
    const player = inventory.snapshot(),
      loot = emptyInventory();
    loot.slots[0] = makeItem(player, "wood", 3);
    inventory.restore(player);
    const id = service.createLoot([0, 0, 0], loot),
      item = structuredClone(loot.slots[0]);
    expect(service.quickTransfer(id, "container", 0).ok).toBe(false);
    expect(service.get(id)).toBeDefined();
    expect(service.transfer(id, "container", 0, "player", CURSOR_SLOT).ok).toBe(
      true,
    );
    expect(service.removeEmptyLootBag(id)).toBe(false);
    expect(inventory.returnCursor().ok).toBe(false);
    expect(service.transfer(id, "player", CURSOR_SLOT, "container", 0).ok).toBe(
      true,
    );
    expect(service.get(id)?.container?.slots[0]).toEqual(item);
    expect(inventory.drop(0, 1, inventory.get(0)!.uid).ok).toBe(true);
    expect(service.transfer(id, "container", 0, "player", CURSOR_SLOT).ok).toBe(
      true,
    );
    expect(inventory.move(CURSOR_SLOT, 0).ok).toBe(true);
    expect(service.removeEmptyLootBag(id)).toBe(true);
    expect(inventory.get(0)).toEqual(item);
    expect(inventory.get(CURSOR_SLOT)).toBeNull();
    expect(inventory.count("wood")).toBe(3);
  });
  it("moves, splits, swaps and quick-transfers existing instances across independent boxes", () => {
    const { service, inventory, place } = setup(),
      a = place(ground("storage-box")),
      b = place(ground("storage-box", [15, 0.01, 10]));
    inventory.add("stone-axe", 1);
    const toolSlot = inventory.slots.findIndex(
        (v) => v?.itemId === "stone-axe",
      ),
      tool = inventory.get(toolSlot)!;
    expect(service.transfer(a.id, "player", toolSlot, "container", 0).ok).toBe(
      true,
    );
    expect(a.container!.slots[0]).toEqual(tool);
    expect(service.transfer(a.id, "player", 0, "container", 1, 75).ok).toBe(
      true,
    );
    expect(a.container!.slots[1]?.quantity).toBe(75);
    expect(
      service.transfer(a.id, "container", 1, "player", CURSOR_SLOT, 38).ok,
    ).toBe(true);
    expect(a.container!.slots[1]?.quantity).toBe(37);
    expect(
      service.transfer(b.id, "player", CURSOR_SLOT, "container", 0).ok,
    ).toBe(true);
    expect(b.container!.slots[0]?.quantity).toBe(38);
    expect(service.quickTransfer(a.id, "container", 0).ok).toBe(true);
    expect(inventory.get(toolSlot)).toEqual(tool);
    expect(inventory.count("wood") + 75).toBe(2000);
  });
  it("rejects stale UID, reservations, partial swap, out-of-range and full targets atomically", () => {
    const { service, inventory, place } = setup(),
      box = place(ground("storage-box"));
    service.transfer(box.id, "player", 0, "container", 0, 50);
    const before = {
      inventory: inventory.snapshot(),
      buildings: service.snapshot(),
    };
    for (const args of [
      [0, 1, 1, "stale"],
      [0, 18, 1, undefined],
      [0, -1, 1, undefined],
    ] as const)
      expect(
        service.transfer(
          box.id,
          "player",
          args[0],
          "container",
          args[1],
          args[2],
          args[3],
        ).ok,
      ).toBe(false);
    expect({
      inventory: inventory.snapshot(),
      buildings: service.snapshot(),
    }).toEqual(before);
    const craft = new CraftingService(inventory);
    craft.enqueue("wooden-club", 1, Date.now());
    expect(service.transfer(box.id, "player", 0, "container", 1).ok).toBe(
      false,
    );
  });
  it("blocks demolition of a nonempty container and its entire supporting chain until emptied", () => {
    const { service, place, attach } = setup(),
      root = place(ground()),
      wall = attach("wall", root, "edge-0-wall"),
      floor = attach("floor", wall, "top");
    const box = place({
      ...ground("storage-box", floor.position),
      grounded: false,
      supportIds: [floor.id],
    });
    service.transfer(box.id, "player", 0, "container", 0, 1);
    for (const p of [root, wall, floor, box])
      expect(service.demolish(p.id, true).ok).toBe(false);
    service.quickTransfer(box.id, "container", 0);
    expect(service.demolish(root.id, true)).toMatchObject({
      ok: true,
      removed: 4,
    });
  });
  it("preserves metadata and durability, and rejects a full box without losing the source stack", () => {
    const { service, inventory, place } = setup(),
      box = place(ground("storage-box"));
    const draft = inventory.snapshot();
    draft.slots[20] = {
      ...makeItem(draft, "stone-axe", 1),
      durability: 17,
      metadata: { maker: "survivor", quality: 2 },
    };
    inventory.restore(draft);
    const tool = structuredClone(inventory.get(20));
    expect(service.transfer(box.id, "player", 20, "container", 0).ok).toBe(
      true,
    );
    for (let i = 1; i < 18; i++) {
      inventory.add("stone-axe", 1);
      const source = inventory.slots.findIndex(
        (a) => a?.itemId === "stone-axe",
      );
      expect(
        service.transfer(box.id, "player", source, "container", i).ok,
      ).toBe(true);
    }
    const before = inventory.snapshot();
    expect(service.quickTransfer(box.id, "player", 0).ok).toBe(false);
    expect(inventory.snapshot()).toEqual(before);
    expect(service.quickTransfer(box.id, "container", 0).ok).toBe(true);
    expect(inventory.slots.find((a) => a?.uid === tool?.uid)).toEqual(tool);
  });
  it("conserves item totals and global UIDs through 2000 randomized cross-container operations", () => {
    const { service, inventory, place } = setup(),
      box = place(ground("storage-box")),
      rng = seededRandom("container-stress");
    const total = () =>
      inventory.count("wood") +
      box.container!.slots.reduce(
        (n, a) => n + (a?.itemId === "wood" ? a.quantity : 0),
        0,
      );
    for (let i = 0; i < 2000; i++) {
      const from = rng() > 0.5 ? "player" : "container",
        to = rng() > 0.5 ? "player" : "container",
        source = Math.floor(rng() * (from === "player" ? 37 : 18)),
        target = Math.floor(rng() * (to === "player" ? 37 : 18));
      if (i % 3 === 0) service.quickTransfer(box.id, from, source);
      else
        service.transfer(
          box.id,
          from,
          source,
          to,
          target,
          i % 3 === 1 ? 1 : undefined,
        );
      expect(total()).toBe(2000);
      const all = [...inventory.slots, ...box.container!.slots].filter(Boolean);
      expect(new Set(all.map((a) => a!.uid)).size).toBe(all.length);
    }
  });
  it("restores IndexedDB buildings, door state, independent contents and campfires after browser-style reconstruction and seed switching", async () => {
    const repo = await IndexedDBMutationRepository.open("stage5-refresh"),
      first = new WorldMutationStore(repo);
    await first.loadSeed("home", defaultConfig);
    first.inventory.add("wood", 300);
    first.inventory.add("wooden-storage-box", 2);
    first.inventory.add("campfire", 1);
    const service = first.buildings,
      root = service.place(ground(), ready).id!,
      wall = service.place(
        snapPlacement(
          buildingRegistry.get("doorway")!,
          service.get(root)!,
          "edge-0-wall",
        )!,
        ready,
      ).id!;
    const door = service.place(
        snapPlacement(
          buildingRegistry.get("door")!,
          service.get(wall)!,
          "opening",
        )!,
        ready,
      ).id!,
      box = service.place(ground("storage-box", [14, 0.01, 10]), ready).id!,
      fire = service.place(ground("campfire", [17, 0.01, 10]), ready).id!;
    service.toggle(door);
    expect(first.survival.addFuel(fire)).toBe(true);
    expect(first.survival.toggleFire(fire)).toBe(true);
    service.transfer(box, "player", 0, "container", 0, 42);
    await first.flush();
    const saved = service.snapshot(),
      items = first.inventory.snapshot();
    const repo2 = await IndexedDBMutationRepository.open("stage5-refresh"),
      second = new WorldMutationStore(repo2);
    await second.loadSeed("home", defaultConfig);
    expect(second.buildings.snapshot()).toEqual(saved);
    expect(second.inventory.snapshot()).toEqual(items);
    expect(second.buildings.get(door)?.doorOpen).toBe(true);
    expect(second.buildings.get(fire)?.lit).toBe(true);
    expect(second.buildings.get(box)?.container?.slots[0]?.quantity).toBe(42);
    await second.loadSeed("elsewhere", defaultConfig);
    expect(second.buildings.pieces.size).toBe(0);
    expect(second.inventory.count("wood")).toBe(0);
    second.buildings.place(ground("foundation", [1, 0.18, 1]), ready);
    await second.loadSeed("home", defaultConfig);
    expect(second.buildings.snapshot()).toEqual(saved);
    const newBox = second.buildings.place(
      ground("storage-box", [25, 0.01, 10]),
      ready,
    );
    expect(newBox.ok).toBe(true);
    expect(saved.pieces.some((p) => p.id === newBox.id)).toBe(false);
    await first.flush();
    await second.flush();
    first.dispose();
    second.dispose();
  });
  it.each([1, 2])(
    "upgrades schema %s without losing tools, material balances or queued crafting",
    async (version) => {
      const repo = await IndexedDBMutationRepository.open(
          `stage5-migration-${version}`,
        ),
        inv = new InventoryService();
      inv.add("wood", 80);
      const crafting = new CraftingService(inv);
      crafting.enqueue("wooden-storage-box", 1, Date.now());
      const old =
        version === 1
          ? {
              version,
              seed: "legacy",
              resources: { wood: 80 },
              loadout: ["stone-axe"],
              mutations: [],
            }
          : {
              version,
              seed: "legacy",
              inventory: inv.snapshot(),
              crafting: crafting.snapshot(),
              mutations: [],
              selectedSlot: 2,
            };
      await repo.save(old as never);
      const store = new WorldMutationStore(repo);
      await store.loadSeed("legacy", defaultConfig);
      await store.flush();
      expect(store.inventory.count("wood")).toBe(80);
      expect(store.buildings.pieces.size).toBe(0);
      expect(
        (
          (await repo.load("legacy")) as {
            version: number;
          }
        ).version,
      ).toBe(SAVE_VERSION);
      if (version === 2) expect(store.crafting.jobs.length).toBe(1);
      else expect(store.inventory.count("stone-axe")).toBe(1);
      store.dispose();
    },
  );
  it("retains one coherent inventory/building transaction on failed writes and prevents further building edits until retry", async () => {
    const repo = await IndexedDBMutationRepository.open("stage5-failed-save"),
      store = new WorldMutationStore(repo);
    await store.loadSeed("home", defaultConfig);
    store.inventory.add("wood", 100);
    await store.flush();
    const write = vi
      .spyOn(repo, "save")
      .mockRejectedValue(new Error("disk full"));
    expect(store.buildings.place(ground(), ready).ok).toBe(true);
    await expect(store.flush()).rejects.toThrow("disk full");
    expect(store.inventory.count("wood")).toBe(70);
    expect(store.buildings.pieces.size).toBe(1);
    expect(
      store.buildings.place(ground("foundation", [15, 0.18, 10]), ready).ok,
    ).toBe(false);
    const persisted = (await repo.load("home")) as {
      inventory: ReturnType<InventoryService["snapshot"]>;
      buildings: {
        pieces: PlacedBuilding[];
      };
    };
    expect(persisted.buildings.pieces).toHaveLength(0);
    expect(persisted.inventory.slots[0]?.quantity).toBe(100);
    write.mockRestore();
    await store.flush();
    expect(store.lastError).toBe("");
    expect(
      (
        (await repo.load("home")) as {
          buildings: {
            pieces: PlacedBuilding[];
          };
        }
      ).buildings.pieces,
    ).toHaveLength(1);
    store.dispose();
  });
});
describe("cached building rendering and spatial lifecycle", () => {
  it("renders hundreds of structures in one batch per type and reuses all geometry during idle updates", () => {
    const scene = new Scene(),
      renderer = new BuildingRenderer(scene),
      records = Array.from({ length: 500 }, (_, i) =>
        record(
          ground(i % 2 ? "foundation" : "wall", [
            (i % 25) * 3,
            0.18,
            Math.floor(i / 25) * 3,
          ]),
          `building-${i}`,
        ),
      );
    renderer.rebuild(records);
    const geometries = buildingRegistry
      .all()
      .map((d) => renderer.assets.get(d.id));
    for (let i = 0; i < 100; i++)
      renderer.update(i / 60, 1 / 60, new Vector3(), () => {});
    expect(
      [...renderer.batches.values()].filter((b) => b.mesh.visible),
    ).toHaveLength(2);
    expect(
      [...renderer.batches.values()].reduce((n, b) => n + b.mesh.count, 0),
    ).toBe(500);
    expect(
      buildingRegistry.all().map((d) => renderer.assets.get(d.id)),
    ).toEqual(geometries);
    for (const geometry of geometries) {
      expect(geometry.getAttribute("position").count).toBeGreaterThan(36);
      expect(geometry.getAttribute("color").count).toBe(
        geometry.getAttribute("position").count,
      );
    }
    renderer.dispose();
    expect(scene.children).toHaveLength(0);
  });
  it("streams physics and render instances out and back without graph rebuilding or duplicate records", async () => {
    const { service, place } = setup();
    place(ground());
    const saved = service.snapshot(),
      physics = await PhysicsWorld.create(),
      scene = new Scene(),
      world = new BuildingWorld(
        service,
        physics,
        scene,
        new InteractionSystem(physics, new PerspectiveCamera()),
      );
    const near = new Vector3(10, 3, 10),
      far = new Vector3(2000, 3, 2000);
    world.update(near, near, 128, 0, 0.016);
    expect(world.physics.active.size).toBe(1);
    const count = physics.colliderCount,
      rebuild = vi.spyOn(world.renderer, "rebuild");
    for (let i = 1; i < 60; i++)
      world.update(near, near, 128, i * 0.016, 0.016);
    expect(rebuild).not.toHaveBeenCalled();
    world.update(far, far, 128, 1, 0.016);
    expect(world.physics.active.size).toBe(0);
    expect(physics.colliderCount).toBe(0);
    world.update(near, near, 128, 2, 0.016);
    expect(world.physics.active.size).toBe(1);
    expect(physics.colliderCount).toBe(count);
    expect(service.snapshot()).toEqual(saved);
    world.dispose();
    physics.dispose();
  });
  it("keeps 500 physical structures in one static batch across 300 idle frames and unloads every collider", async () => {
    const { service } = setup(),
      seed = service.seed;
    service.restore(
      {
        nextId: 501,
        pieces: Array.from({ length: 500 }, (_, i) =>
          record(
            ground("foundation", [
              ((i % 25) - 12) * 3.2,
              0.18,
              (Math.floor(i / 25) - 10) * 3.2,
            ]),
            `b1:${seed}:${i + 1}`,
          ),
        ),
      },
      seed,
    );
    const physics = await PhysicsWorld.create(),
      scene = new Scene(),
      world = new BuildingWorld(
        service,
        physics,
        scene,
        new InteractionSystem(physics, new PerspectiveCamera()),
      ),
      position = new Vector3(0, 2, 0);
    world.update(position, position, 128, 0, 0.016);
    const rebuild = vi.spyOn(world.renderer, "rebuild"),
      revision = service.revision;
    expect(physics.colliderCount).toBe(500);
    expect(world.renderer.batches.get("foundation")!.mesh.count).toBe(500);
    for (let i = 1; i <= 300; i++)
      world.update(position, position, 128, i * 0.016, 0.016);
    expect(rebuild).not.toHaveBeenCalled();
    expect(service.revision).toBe(revision);
    world.clear();
    expect(physics.colliderCount).toBe(0);
    world.dispose();
    physics.dispose();
  });
});
