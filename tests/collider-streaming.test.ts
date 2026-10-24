import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { terrainColliderTiles } from "../src/physics/TerrainColliderGeometry";
import { TerrainPhysicsManager } from "../src/physics/TerrainPhysicsManager";
import { FIXED_DT, PhysicsWorld } from "../src/physics/PhysicsWorld";
import { PlayerController } from "../src/player/PlayerController";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { defaultConfig, type ChunkData } from "../src/world/types";
import { resourceId } from "../src/resources/ResourceIdentity";
import { StreamingBudget } from "../src/core/StreamingBudget";

const config = {
  ...defaultConfig,
  generatorVersion: 1 as const,
  amplitude: 0,
  resolution: 64,
  seaLevel: -100,
  vegetationDensity: 0,
};
const generator = new TerrainGenerator(config);
const at = { x: 64, z: 64 };
function flush(manager: TerrainPhysicsManager, position = at) {
  let steps = 0;
  while (manager.diagnostics.queued) {
    manager.update(position);
    if (++steps > 10000) throw Error("Collision work did not settle");
  }
}
function triangles(data: Pick<ChunkData, "positions" | "indices">): string[] {
  const out: string[] = [];
  for (let i = 0; i < data.indices.length; i += 3) {
    const vertices: number[] = [];
    for (let j = 0; j < 3; j++) {
      const v = data.indices[i + j] * 3;
      vertices.push(...data.positions.subarray(v, v + 3));
    }
    out.push(vertices.join(","));
  }
  return out.sort();
}

describe("budgeted exact terrain collision", () => {
  it("keeps making safe ground progress even with an exhausted shared client budget", async () => {
    manager.dispose();
    const budget = new StreamingBudget(0);
    manager = new TerrainPhysicsManager(physics, config, () => false, {
      activationBudgetMs: 1,
      streamingBudget: budget,
    });
    manager.add("0,0", generator.generateChunk(0, 0, false), 0, 0);
    expect(manager.hasSupport(64, 64)).toBe(false);
    for (let i = 0; i < 256 && !manager.hasSupport(64, 64); i++) {
      budget.beginFrame();
      manager.update(at);
    }
    expect(manager.hasSupport(64, 64)).toBe(true);
    expect(physics.colliderCount).toBeGreaterThan(0);
  });
  let physics: PhysicsWorld, manager: TerrainPhysicsManager;
  beforeEach(async () => {
    physics = await PhysicsWorld.create();
    manager = new TerrainPhysicsManager(physics, config, () => false, {
      activationBudgetMs: 0,
    });
  });
  afterEach(() => {
    manager.dispose();
    physics.dispose();
  });

  it("partitions exact oriented triangles, including a real opening, without extra faces", () => {
    const data = generator.generateChunk(0, 0, false);
    const indices: number[] = [];
    for (let i = 0; i < data.indices.length; i += 3) {
      const v = data.indices[i] * 3;
      if (
        Math.abs(data.positions[v] - 64) < 8 &&
        Math.abs(data.positions[v + 2] - 64) < 8
      )
        continue;
      indices.push(...data.indices.subarray(i, i + 3));
    }
    data.indices = new Uint32Array(indices);
    const tiled: string[] = [];
    let count = 0;
    for (const mesh of terrainColliderTiles(data, 128)) {
      if (!mesh) continue;
      count++;
      tiled.push(...triangles(mesh));
    }
    expect(count).toBe(16);
    expect(tiled.sort()).toEqual(triangles(data));
  });
  it("does not advertise partial ground as safe and completes while the focus stays stationary", () => {
    manager.add("0,0", generator.generateChunk(0, 0, false), 0, 0);
    expect(physics.colliderCount).toBe(0);
    for (let i = 0; i < 150; i++) {
      if (physics.colliderCount) break;
      manager.update(at);
    }
    expect(physics.colliderCount).toBeGreaterThan(0);
    expect(manager.hasSupport(64, 64)).toBe(false);
    const waitingPlayer = new PlayerController(physics, manager);
    try {
      waitingPlayer.teleport(64, 10, 64);
      const y = waitingPlayer.position.y;
      for (let i = 0; i < 30; i++) {
        physics.advance(
          FIXED_DT,
          (dt) =>
            waitingPlayer.step(
              dt,
              { x: 1, z: 0, jump: false, crouch: false, sprint: false },
              0,
            ),
          () => waitingPlayer.afterStep(),
        );
      }
      expect(waitingPlayer.position.y).toBeCloseTo(y, 5);
      expect(waitingPlayer.position.x).toBe(64);
    } finally {
      waitingPlayer.dispose();
    }
    flush(manager);
    expect(manager.hasSupport(64, 64)).toBe(true);
    expect(physics.colliderCount).toBe(16);
    physics.world.step();
    expect(physics.ground(32, 32, 20)?.timeOfImpact).toBeCloseTo(20, 3);
  });
  it("cancels partial jobs on unload, fast travel and reset without leaking colliders", () => {
    const data = generator.generateChunk(0, 0, false);
    manager.add("0,0", data, 0, 0);
    while (!physics.colliderCount) manager.update(at);
    manager.remove("0,0");
    expect(physics.colliderCount).toBe(0);
    expect(manager.diagnostics.queued).toBe(0);
    manager.add("0,0", data, 0, 0);
    while (!physics.colliderCount) manager.update(at);
    manager.update({ x: 1280, z: 1280 });
    expect(physics.colliderCount).toBe(0);
    expect(manager.diagnostics.queued).toBe(0);
    manager.update(at);
    flush(manager);
    expect(manager.hasSupport(64, 64)).toBe(true);
    manager.reset();
    expect(manager.diagnostics.queued).toBe(0);
    expect(physics.colliderCount).toBe(0);
  });
  it("preserves harvested IDs while generation is pending and replaces ready surfaces atomically", () => {
    const removed = new Set<string>();
    manager.dispose();
    manager = new TerrainPhysicsManager(
      physics,
      config,
      (id) => removed.has(id),
      { activationBudgetMs: 0 },
    );
    const data = generator.generateChunk(0, 0, false);
    data.details = [
      {
        kind: "tree",
        x: 20,
        y: 0,
        z: 20,
        scale: 1,
        rotation: 0,
        tint: 0.5,
        spawnIndex: 77,
      },
      {
        kind: "rock",
        x: 30,
        y: 0,
        z: 20,
        scale: 1,
        rotation: 0,
        tint: 0.5,
        spawnIndex: 88,
      },
    ];
    manager.add("0,0", data, 0, 0);
    removed.add(resourceId(config.seed, "tree", 0, 0, 77, 128, 1));
    flush(manager);
    expect(physics.colliderCount).toBe(17);
    let rock: number | undefined;
    physics.world.forEachCollider((c) => {
      if (manager.resourceForCollider(c.handle)?.endsWith(":rock:88"))
        rock = c.handle;
    });
    expect(rock).toBeDefined();
    const changed = {
      ...data,
      positions: data.positions.map((v, i) => (i % 3 === 1 ? v + 1 : v)),
    };
    manager.add("0,0", changed, 0, 0);
    expect(manager.hasSupport(64, 64)).toBe(true);
    expect(manager.diagnostics.queued).toBe(0);
    expect(physics.colliderCount).toBe(17);
    physics.world.step();
    expect(physics.ground(64, 64, 20)?.timeOfImpact).toBeCloseTo(19, 3);
  });
  it("walks a real capsule across tiled sloped ground without catches or falling", () => {
    const data = generator.generateChunk(0, 0, false);
    for (let i = 0; i < data.positions.length; i += 3)
      data.positions[i + 1] = data.positions[i] * 0.1;
    manager.add("0,0", data, 0, 0);
    flush(manager);
    physics.world.step();
    const player = new PlayerController(physics, manager);
    try {
      player.teleport(28, 3, 64);
      const input = { x: 0, z: 0, jump: false, crouch: false, sprint: false };
      for (let i = 0; i < 60; i++)
        physics.advance(
          FIXED_DT,
          (dt) => player.step(dt, input, 0),
          () => player.afterStep(),
        );
      for (let i = 0; i < 960; i++) {
        physics.advance(
          FIXED_DT,
          (dt) => player.step(dt, { ...input, x: 1 }, 0),
          () => player.afterStep(),
        );
        expect(
          Math.abs(player.position.y - player.position.x * 0.1 - 0.925),
        ).toBeLessThan(0.12);
      }
      expect(player.position.x).toBeGreaterThan(96);
      expect(player.grounded).toBe(true);
      for (let i = 0; i < 960; i++) {
        physics.advance(
          FIXED_DT,
          (dt) => player.step(dt, { ...input, x: -1 }, 0),
          () => player.afterStep(),
        );
        expect(
          Math.abs(player.position.y - player.position.x * 0.1 - 0.925),
        ).toBeLessThan(0.12);
      }
      expect(player.position.x).toBeLessThan(30);
      expect(player.position.x).toBeGreaterThan(20);
    } finally {
      player.dispose();
    }
  });
  it("keeps server activation synchronous for the union of distant players", () => {
    manager.dispose();
    manager = new TerrainPhysicsManager(physics, config);
    manager.updateMany([at, { x: 1280, z: 1280 }]);
    const data = generator.generateChunk(0, 0, false);
    manager.add("0,0", data, 0, 0);
    manager.add("10,10", data, 10, 10);
    expect(manager.hasSupport(64, 64)).toBe(true);
    expect(manager.hasSupport(1344, 1344)).toBe(true);
    expect(physics.colliderCount).toBe(2);
    expect(manager.diagnostics.queued).toBe(0);
  });
});
