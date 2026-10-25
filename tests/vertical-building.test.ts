import { afterEach, describe, it, expect } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { Scene, Vector3 } from "three/webgpu";
import {
  PhysicsWorld,
  groups,
  Layers,
  FIXED_DT,
} from "../src/physics/PhysicsWorld";
import {
  PlayerController,
  type MovementInput,
} from "../src/player/PlayerController";
import { InventoryService } from "../src/inventory/InventoryService";
import { BuildingService } from "../src/building/BuildingService";
import { BuildingPhysics } from "../src/building/BuildingPhysics";
import { BuildingGeometry } from "../src/building/BuildingGeometry";
import { BuildingWorld } from "../src/building/BuildingWorld";
import { InteractionSystem } from "../src/interaction/InteractionSystem";
import { PerspectiveCamera } from "three/webgpu";
import { buildingCoversPoint } from "../src/building/BuildingCover";
import {
  captureCatalog,
  commitCatalog,
  validateCatalog,
} from "../src/mods/ModCatalog";
import { prepareMods, installMods } from "../src/mods/ModLoader";
import { modSession } from "../src/mods/ModSession";
import verticalExample from "../public/mods/vertical-example/mod.json?raw";
import {
  buildingRegistry,
  type BuildingType,
  type Vec3,
} from "../src/building/BuildingRegistry";
import { snapPlacement, worldPoint } from "../src/building/BuildingSnapping";
import type {
  PlacedBuilding,
  BuildingPlacement,
} from "../src/building/BuildingTypes";
const idle: MovementInput = {
  x: 0,
  z: 0,
  sprint: false,
  crouch: false,
  jump: false,
};
const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
});
async function fixture(opening: BuildingType = "hatch-frame", yaw = 0) {
  const physics = await PhysicsWorld.create();
  physics.world.createCollider(
    RAPIER.ColliderDesc.cuboid(50, 0.1, 50)
      .setTranslation(0, -0.1, 0)
      .setCollisionGroups(groups(Layers.terrain)),
  );
  const inventory = new InventoryService();
  inventory.add("wood", 1000);
  const service = new BuildingService(inventory);
  service.restore(null, "vertical-test");
  const player = new PlayerController(physics, { hasSupport: () => true });
  player.teleport(20, 0.1, 20);
  const buildings = new BuildingPhysics(physics, service);
  const autoClimbing = () => {
    player.ladder.nearby = () =>
      buildings.nearbyLadders(player.position.x, player.position.z);
    player.ladder.isValid = (id) =>
      service.isSupported(id) && buildings.active.has(id);
    player.ladder.isTargetCollider = (id, handle) =>
      buildings.colliderOwners.get(handle) === id;
  };
  cleanup.push(() => {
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
    physics.world.step();
    return service.get(result.id!)!;
  };
  const attach = (
    type: BuildingType,
    parent: PlacedBuilding,
    socket: string,
    turn = 0,
  ) => {
    const p = snapPlacement(buildingRegistry.get(type)!, parent, socket, turn);
    expect(p).not.toBeNull();
    return put(p!);
  };
  const root = put({
      type: "foundation",
      position: [0, 0.18, 0],
      yaw,
      grounded: true,
      supportIds: [],
    }),
    wall = attach(
      "wall",
      root,
      opening === "stair-opening" ? "edge-1-wall" : "edge-0-wall",
    ),
    frame = attach(opening, wall, "top", opening === "stair-opening" ? 1 : 0);
  const run = (n: number, input = idle, pitch = 0.3, viewYaw = 0) => {
    for (let i = 0; i < n; i++)
      physics.advance(
        FIXED_DT,
        (dt) => player.step(dt, input, viewYaw, pitch),
        () => player.afterStep(),
      );
  };
  const climb = (p: PlacedBuilding) =>
    player.ladder.begin({
      id: p.id,
      origin: p.position,
      yaw: p.yaw,
      definition: buildingRegistry.get(p.type)!.climb!,
    });
  const untilExit = (z: number) => {
    let n = 0;
    while (player.ladder.active && n++ < 400) run(1, { ...idle, z });
    expect(player.ladder.active, player.ladder.hint).toBe(false);
  };
  return {
    physics,
    inventory,
    service,
    player,
    buildings,
    put,
    attach,
    root,
    wall,
    frame,
    run,
    autoClimbing,
    climb,
    untilExit,
  };
}
describe("vertical access with real Rapier traversal", () => {
  it.each([0, Math.PI / 2])(
    "automatically catches a ladder and follows camera pitch at yaw %s",
    async (yaw) => {
      const f = await fixture("hatch-frame", yaw),
        ladder = f.attach("ladder", f.frame, "ladder");
      f.autoClimbing();
      const start = worldPoint([0, 0.07, -0.65], ladder.position, ladder.yaw);
      f.player.teleport(...start);
      f.run(20);
      f.run(1, { ...idle, z: -1 }, 0, ladder.yaw + Math.PI);
      expect(f.player.ladder.active).toBe(false);
      f.run(40, { ...idle, z: -1 }, 0.25, ladder.yaw + Math.PI);
      expect(f.player.ladder.active).toBe(true);
      const high = f.player.position.y;
      f.run(12, { ...idle, z: -1 }, 0);
      expect(f.player.position.y).toBeCloseTo(high, 3);
      f.run(12, { ...idle, z: -1 }, -0.25);
      expect(f.player.position.y).toBeLessThan(high - 0.3);
      f.run(1, { ...idle, z: -1, jump: true }, 0.25);
      expect(f.player.ladder.active).toBe(false);
      f.run(10, { ...idle, z: -1 }, 0.25);
      expect(f.player.ladder.active).toBe(false);
      expect(f.player.movementSnapshot().ladderCooldown).toBeGreaterThan(0);
    },
  );
  it("automatically mounts from the top to descend without an interaction", async () => {
    const f = await fixture(),
      ladder = f.attach("ladder", f.frame, "ladder");
    f.autoClimbing();
    const top = worldPoint(
      buildingRegistry.get("ladder")!.climb!.topExit,
      ladder.position,
      ladder.yaw,
    );
    f.player.teleport(top[0], top[1] + 0.025, top[2]);
    f.run(1, { ...idle, z: -1 }, -0.3, ladder.yaw);
    expect(f.player.ladder.active).toBe(true);
    f.run(100, { ...idle, z: -1 }, -0.3, ladder.yaw);
    expect(f.player.ladder.active).toBe(false);
    expect(f.player.position.y - f.player.height / 2).toBeLessThan(0.4);
  });
  it("does not automatically attach through a solid obstruction", async () => {
    const f = await fixture(), ladder = f.attach("ladder", f.frame, "ladder");
    f.autoClimbing();
    const start = worldPoint([0, 0.07, -0.65], ladder.position, ladder.yaw);
    f.player.teleport(...start);
    f.physics.world.createCollider(RAPIER.ColliderDesc.cuboid(1, 0.8, 0.05).setTranslation(0, 1, -0.05).setCollisionGroups(groups(Layers.obstacle)));
    f.physics.world.step();
    f.run(20, { ...idle, z: -1 }, 0.25, Math.PI);
    expect(f.player.ladder.active).toBe(false);
  });
  it("uses the normal floor anchors and charges exact costs only after valid placement", async () => {
    const f = await fixture();
    expect(f.frame.position).toEqual([0, 3.18, 0]);
    expect(f.service.isSupported(f.frame.id)).toBe(true);
    expect(f.inventory.count("wood")).toBe(935);
    const before = f.inventory.snapshot(),
      candidate = snapPlacement(
        buildingRegistry.get("hatch")!,
        f.frame,
        "hatch",
      )!;
    expect(
      f.service.place(candidate, () => ({ ok: false, error: "Blocked" })).ok,
    ).toBe(false);
    expect(f.inventory.snapshot()).toEqual(before);
    expect(
      snapPlacement(buildingRegistry.get("hatch")!, f.wall, "top"),
    ).toBeNull();
    expect(
      snapPlacement(buildingRegistry.get("ladder")!, f.frame, "ladder"),
    ).not.toBeNull();
  });
  it("provides actual open mesh and collision, with no hidden full-floor plate", async () => {
    const f = await fixture(),
      geometry = new BuildingGeometry();
    cleanup.push(() => geometry.dispose());
    const ray = new RAPIER.Ray({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }),
      hit = f.physics.world.castRay(
        ray,
        6,
        true,
        undefined,
        groups(Layers.player, Layers.building),
      );
    expect(hit?.timeOfImpact).toBeGreaterThan(4);
    const g = geometry.get("hatch-frame");
    expect(g.getAttribute("position").count).toBeGreaterThan(50);
    for (let i = 0; i < g.getAttribute("position").count; i++) {
      const p = g.getAttribute("position");
      expect(
        Math.abs(p.getX(i)) >= 0.7 - 1e-5 || Math.abs(p.getZ(i)) >= 0.8 - 1e-5,
      ).toBe(true);
    }
  });
  it("charges 10 wood for the hatch and 12 for the ladder and rejects a misaligned hatch hinge", async () => {
    const f = await fixture();
    f.attach("hatch", f.frame, "hatch");
    f.attach("ladder", f.frame, "ladder");
    expect(f.inventory.count("wood")).toBe(913);
    const p = snapPlacement(buildingRegistry.get("hatch")!, f.frame, "hatch")!;
    p.yaw += Math.PI / 2;
    expect(f.service.place(p, () => ({ ok: true })).ok).toBe(false);
    expect(f.inventory.count("wood")).toBe(913);
  });
  it("blocks a closed hatch, clears it when open, and refuses to close through a player", async () => {
    const f = await fixture(),
      hatch = f.attach("hatch", f.frame, "hatch");
    f.player.teleport(0, 3.3, 0);
    f.run(50);
    expect(f.player.position.y - f.player.height / 2).toBeCloseTo(3.205, 2);
    expect(
      f.service.toggle(hatch.id, () =>
        f.buildings.validateDoorToggle(hatch, f.player.collider),
      ).ok,
    ).toBe(false);
    f.player.teleport(20, 0.1, 20);
    expect(
      f.service.toggle(hatch.id, () =>
        f.buildings.validateDoorToggle(hatch, f.player.collider),
      ).ok,
    ).toBe(true);
    f.buildings.animateDoor(hatch, 1);
    f.physics.world.step();
    f.player.teleport(0, 3.25, 0);
    f.run(65);
    expect(f.player.position.y - f.player.height / 2).toBeLessThan(0.3);
    f.player.teleport(0, 2.2, 0);
    expect(f.buildings.validateDoorToggle(hatch, f.player.collider).ok).toBe(
      false,
    );
  });
  it("climbs up and transfers onto the upper floor, then climbs down without teleporting", async () => {
    const f = await fixture(),
      ladder = f.attach("ladder", f.frame, "ladder");
    f.player.teleport(0, 0.25, 0);
    f.run(30);
    expect(f.climb(ladder)).toBe(true);
    let previous = f.player.position.y;
    for (let i = 0; i < 8; i++) {
      f.run(1, { ...idle, z: -1 });
      expect(Math.abs(f.player.position.y - previous)).toBeLessThan(
        buildingRegistry.get("ladder")!.climb!.speed * FIXED_DT + 0.001,
      );
      previous = f.player.position.y;
    }
    f.untilExit(-1);
    expect(f.player.position.y - f.player.height / 2).toBeCloseTo(3.205, 1);
    expect(f.player.position.z).toBeGreaterThan(1);
    expect(f.climb(ladder)).toBe(true);
    f.untilExit(1);
    expect(f.player.position.y - f.player.height / 2).toBeCloseTo(0.205, 1);
    expect(f.player.position.z).toBeLessThan(ladder.position[2] - 0.7);
  });
  it("stops upward climbing under a closed hatch and resumes after it opens", async () => {
    const f = await fixture(),
      hatch = f.attach("hatch", f.frame, "hatch"),
      ladder = f.attach("ladder", f.frame, "ladder");
    f.player.teleport(0, 0.25, 0);
    f.run(20);
    expect(f.climb(ladder)).toBe(true);
    f.run(150, { ...idle, z: -1 });
    expect(f.player.position.y + f.player.height / 2).toBeLessThan(3.1);
    expect(f.player.ladder.active).toBe(true);
    expect(
      f.service.toggle(hatch.id, () =>
        f.buildings.validateDoorToggle(hatch, f.player.collider),
      ).ok,
    ).toBe(true);
    f.buildings.animateDoor(hatch, 1);
    f.physics.world.step();
    f.untilExit(-1);
    expect(f.player.position.y - f.player.height / 2).toBeGreaterThan(3);
  });
  it("supports Space dismount, stamina consumption and invalidated/unloaded ladders", async () => {
    const f = await fixture(),
      ladder = f.attach("ladder", f.frame, "ladder");
    f.player.teleport(0, 0.25, 0);
    f.run(20);
    expect(f.climb(ladder)).toBe(true);
    f.run(20, { ...idle, z: -1 });
    expect(f.player.stats.stamina).toBeLessThan(100);
    f.run(1, { ...idle, jump: true });
    expect(f.player.ladder.active).toBe(false);
    expect(f.player.verticalVelocity).toBeGreaterThan(0);
    f.player.teleport(0, 0.25, 0);
    f.run(20);
    expect(f.climb(ladder)).toBe(true);
    f.player.ladder.isValid = () => false;
    f.run(1);
    expect(f.player.ladder.active).toBe(false);
  });
  it("rejects attaching from far away and does not climb an ordinary nearby wall", async () => {
    const f = await fixture(),
      ladder = f.attach("ladder", f.wall, "ladder-front");
    expect(f.climb(ladder)).toBe(false);
    f.player.teleport(0, 0.25, -3);
    f.run(80, { ...idle, z: 1 });
    expect(f.player.position.y - f.player.height / 2).toBeLessThan(0.3);
    expect(f.player.ladder.active).toBe(false);
  });
  it("restores hatch state, ladder attachment and colliders through streaming", async () => {
    const f = await fixture(),
      hatch = f.attach("hatch", f.frame, "hatch"),
      ladder = f.attach("ladder", f.frame, "ladder");
    expect(f.service.toggle(hatch.id).ok).toBe(true);
    const saved = f.service.snapshot();
    f.buildings.clear();
    f.service.restore(saved, f.service.seed);
    f.buildings.reconcile([...f.service.pieces.values()]);
    expect(f.service.get(hatch.id)?.doorOpen).toBe(true);
    expect(f.service.get(ladder.id)?.snap).toEqual(ladder.snap);
    expect(f.buildings.active.size).toBe(5);
    f.buildings.reconcile([]);
    expect(f.buildings.active.size).toBe(0);
    f.buildings.reconcile([...f.service.pieces.values()]);
    expect(f.buildings.active.size).toBe(5);
  });
  it("removes the hatch and ladder with their supporting frame", async () => {
    const f = await fixture();
    f.attach("hatch", f.frame, "hatch");
    f.attach("ladder", f.frame, "ladder");
    expect(f.service.demolish(f.frame.id, true)).toMatchObject({
      ok: true,
      removed: 3,
    });
    f.buildings.reconcile([...f.service.pieces.values()]);
    expect(f.buildings.active.size).toBe(2);
  });
  it("walks up the existing stairs through the opening onto a neighbouring upper landing", async () => {
    const f = await fixture("stair-opening"),
      stairs = f.attach("stairs", f.frame, "stair-run");
    f.attach("floor", f.frame, "edge-0-deck");
    expect(stairs.position).toEqual([0, 0.18, 0]);
    // Start above the ramp (about 0.60 m here), not embedded in its collider.
    f.player.teleport(0, 1, 1.15);
    f.run(30);
    let max = 0;
    for (let i = 0; i < 180; i++) {
      f.run(1, { ...idle, z: -1 });
      max = Math.max(max, f.player.position.y - f.player.height / 2);
    }
    expect(max).toBeGreaterThan(3);
    expect(f.player.position.z).toBeLessThan(-2);
  });
  it.each([Math.PI / 2, Math.PI, Math.PI * 1.5])(
    "traverses a rotated hatch and ladder at yaw %s",
    async (yaw) => {
      const f = await fixture("hatch-frame", yaw),
        h = f.attach("hatch", f.frame, "hatch"),
        l = f.attach("ladder", f.frame, "ladder");
      f.service.toggle(h.id);
      f.buildings.animateDoor(h, 1);
      f.physics.world.step();
      f.player.teleport(0, 0.3, 0);
      f.run(20);
      expect(f.climb(l)).toBe(true);
      f.untilExit(-1);
      expect(f.player.position.y - f.player.height / 2).toBeGreaterThan(3);
      expect(f.climb(l)).toBe(true);
      f.untilExit(1);
      expect(f.player.position.y - f.player.height / 2).toBeLessThan(0.3);
    },
  );
  it("walks down through the stairwell onto a lower landing", async () => {
    const f = await fixture("stair-opening");
    f.attach("stairs", f.frame, "stair-run");
    f.attach("floor", f.frame, "edge-0-deck");
    f.attach("foundation", f.root, "edge-2");
    f.player.teleport(0, 3.3, -2.3);
    f.run(20);
    let n = 0;
    while (f.player.position.z < 2 && n++ < 200) f.run(1, { ...idle, z: 1 });
    expect(f.player.position.z).toBeGreaterThan(1.9);
    expect(f.player.position.y - f.player.height / 2).toBeCloseTo(0.205, 1);
  });
  it("never climbs through an ordinary solid upper floor", async () => {
    const f = await fixture("floor"),
      l = f.attach("ladder", f.wall, "ladder-back");
    f.player.teleport(...([l.position[0], 0.25, l.position[2]] as Vec3));
    f.run(20);
    expect(f.climb(l)).toBe(true);
    f.run(180, { ...idle, z: -1 });
    expect(f.player.position.y + f.player.height / 2).toBeLessThan(3.18);
    expect(f.player.ladder.active).toBe(true);
  });
  it("holds at an endpoint without a safe upper landing and freezes movement in overlays", async () => {
    const f = await fixture(),
      l = f.attach("ladder", f.wall, "ladder-front");
    f.player.teleport(l.position[0], 0.1, l.position[2]);
    f.run(20);
    expect(f.climb(l)).toBe(true);
    f.player.ladder.target = {
      ...f.player.ladder.target!,
      definition: {
        ...f.player.ladder.target!.definition,
        topExit: [0, 3, -4],
      },
    };
    f.player.ladder.paused = true;
    const start = f.player.position.clone();
    f.run(30, { ...idle, z: -1 });
    expect(f.player.position.distanceTo(start)).toBeLessThan(0.001);
    f.player.ladder.paused = false;
    f.run(200, { ...idle, z: -1 });
    expect(f.player.ladder.active).toBe(true);
    expect(f.player.ladder.hint).toContain("No clear landing");
  });
  it("stops a moving hatch if a player enters its swing after the toggle", async () => {
    const f = await fixture(),
      h = f.attach("hatch", f.frame, "hatch");
    f.buildings.clear();
    const scene = new Scene(),
      world = new BuildingWorld(
        f.service,
        f.physics,
        scene,
        new InteractionSystem(f.physics, new PerspectiveCamera()),
      );
    cleanup.push(() => world.dispose());
    world.toggleGuard = (p, progress) =>
      world.physics.validateDoorToggle(p, f.player.collider, progress).ok;
    world.update(new Vector3(), f.player.position, 20, 0, 0);
    expect(f.service.toggle(h.id).ok).toBe(true);
    f.player.teleport(0, 3.3, 0);
    world.update(new Vector3(), f.player.position, 20, 0.1, 0.1);
    expect(
      Math.hypot(
        world.physics.active.get(h.id)![0].rotation().x,
        world.physics.active.get(h.id)![0].rotation().z,
      ),
    ).toBeLessThan(0.001);
    f.player.teleport(20, 0.1, 20);
    world.update(new Vector3(), f.player.position, 30, 0.2, 0.1);
    expect(
      Math.hypot(
        world.physics.active.get(h.id)![0].rotation().x,
        world.physics.active.get(h.id)![0].rotation().z,
      ),
    ).toBeGreaterThan(0.05);
  });
  it("excludes real holes from weather protection and includes a closed hatch", async () => {
    const f = await fixture(),
      h = f.attach("hatch", f.frame, "hatch");
    expect(buildingCoversPoint(f.frame, 0, 0)).toBe(false);
    expect(buildingCoversPoint(f.frame, 1.2, 0)).toBe(true);
    expect(buildingCoversPoint(h, 0, 0)).toBe(true);
    f.service.toggle(h.id);
    expect(buildingCoversPoint(h, 0, 0)).toBe(false);
  });
  it("registers modded climbables and rejects invalid openings without changing existing definitions", () => {
    const baseline = captureCatalog();
    cleanup.push(() => {
      commitCatalog(baseline);
      modSession.configure([]);
    });
    expect(
      prepareMods(
        [
          {
            manifest: JSON.parse(verticalExample),
            fingerprint: "sample",
            source: "sample",
          },
        ],
        baseline,
      ).catalog.buildings["vertical-example:quick-ladder"].climb?.speed,
    ).toBe(2.5);
    const ladder = structuredClone(buildingRegistry.get("ladder")!);
    ladder.id = "verticalmod:ladder";
    ladder.model = "ladder";
    ladder.climb!.speed = 1.5;
    const prepared = prepareMods(
      [
        {
          manifest: {
            apiVersion: 1,
            id: "verticalmod",
            version: "1.0.0",
            name: "Vertical mod",
            content: { buildings: { add: [ladder] } },
          },
          fingerprint: "test",
          source: "test",
        },
      ],
      baseline,
    );
    installMods(prepared);
    expect(buildingRegistry.get(ladder.id)?.climb?.speed).toBe(1.5);
    const g = new BuildingGeometry();
    g.dispose();
    const bad = structuredClone(prepared.catalog);
    bad.buildings["hatch-frame"].opening!.width = 6;
    expect(() => validateCatalog(bad)).toThrow("Invalid building");
  });
});
