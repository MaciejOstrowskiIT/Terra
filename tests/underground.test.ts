import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { defaultConfig } from "../src/world/types";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { generateCaveNetwork } from "../src/underground/CaveNetworkGenerator";
import { CaveField } from "../src/underground/CaveField";
import { generateCaveData } from "../src/underground/CaveGeneration";
import { cutCaveEntrances } from "../src/underground/CaveSurface";
import {
  PhysicsWorld,
  groups,
  Layers,
  FIXED_DT,
} from "../src/physics/PhysicsWorld";
import { TerrainPhysicsManager } from "../src/physics/TerrainPhysicsManager";
import { PlayerController } from "../src/player/PlayerController";
import type { CaveData } from "../src/underground/CaveTypes";
const config = {
  ...defaultConfig,
  seed: "cave-fixture",
  generatorVersion: 1 as const,
  caveVersion: 1 as const,
  heightScale: 100,
  amplitude: 0,
  seaLevel: -50,
  vegetationDensity: 0,
};
let data: CaveData;
beforeAll(() => {
  data = generateCaveData(config, 0, 0)!;
  expect(data).toBeDefined();
}, 30000);
describe("procedural underground vertical slice", () => {
  it("generates a deterministic connected network with stable IDs", () => {
    const t = new TerrainGenerator(config),
      a = generateCaveNetwork(t, 0, 0)!,
      b = generateCaveNetwork(t, 0, 0)!;
    expect(a).toEqual(b);
    const seen = new Set([0]);
    for (let i = 0; i < a.nodes.length; i++)
      for (const edge of a.edges) {
        if (seen.has(edge.a)) seen.add(edge.b);
        if (seen.has(edge.b)) seen.add(edge.a);
      }
    expect(seen.size).toBe(a.nodes.length);
    expect(a.entrances.length).toBeGreaterThan(0);
  });
  it("extracts a bounded indexed 3D shell with valid triangles", () => {
    expect(data.indices.length).toBeGreaterThan(1000);
    expect(data.positions.length / 3).toBeLessThan(200000);
    expect(data.indices.length / 3).toBeLessThan(200000);
    for (let i = 0; i < data.indices.length; i += 3) {
      const a = data.indices[i] * 3,
        b = data.indices[i + 1] * 3,
        c = data.indices[i + 2] * 3;
      expect(Math.max(a, b, c)).toBeLessThan(data.positions.length);
      const ax = data.positions[b] - data.positions[a],
        ay = data.positions[b + 1] - data.positions[a + 1],
        az = data.positions[b + 2] - data.positions[a + 2],
        bx = data.positions[c] - data.positions[a],
        by = data.positions[c + 1] - data.positions[a + 1],
        bz = data.positions[c + 2] - data.positions[a + 2];
      if (
        Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) <
        1e-6
      )
        throw new Error("Degenerate cave triangle");
    }
  });
  it("does not extract above-ground box walls around entrance sampling bounds", () => {
    const terrain = new TerrainGenerator(config),
      origin = data.network.origin;
    let protrusion = -Infinity;
    for (let i = 0; i < data.positions.length; i += 3)
      protrusion = Math.max(
        protrusion,
        data.positions[i + 1] +
          origin[1] -
          terrain.height(
            data.positions[i] + origin[0],
            data.positions[i + 2] + origin[2],
          ),
      );
    expect(protrusion).toBeLessThanOrEqual(0.001);
  });
  it("clips entrance walls against the actual v2 surface on the reported world", () => {
    const settings = {
        ...defaultConfig,
        seed: "dupa2",
        generatorVersion: 2 as const,
        caveVersion: 1 as const,
      },
      terrain = new TerrainGenerator(settings),
      cave = generateCaveData(settings, -1, -1)!;
    expect(cave).toBeDefined();
    const origin = cave.network.origin;
    for (let i = 0; i < cave.positions.length; i += 3)
      if (
        cave.positions[i + 1] + origin[1] >
        terrain.height(
          cave.positions[i] + origin[0],
          cave.positions[i + 2] + origin[2],
        ) +
          0.001
      )
        throw new Error("Cave geometry protrudes above the v2 surface");
    expect(cave.indices.length).toBeGreaterThan(1000);
  }, 30000);
  it("does not leave an invisible above-ground entrance collider after clipping", async () => {
    const physics = await PhysicsWorld.create(),
      entry = data.network.entrances[0],
      origin = data.network.origin;
    try {
      physics.world.createCollider(
        RAPIER.ColliderDesc.trimesh(
          data.positions,
          data.indices,
          RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
        )
          .setTranslation(...origin)
          .setCollisionGroups(groups(Layers.terrain)),
      );
      physics.world.step();
      const hit = physics.world.castRay(
        new RAPIER.Ray(
          {
            x: entry.position[0] - 12,
            y: entry.position[1] + 3,
            z: entry.position[2],
          },
          { x: 1, y: 0, z: 0 },
        ),
        entry.length + 24,
        true,
      );
      expect(hit).toBeNull();
    } finally {
      physics.dispose();
    }
  });
  it("opens matching surface/render collision triangles and traverses down and back out", async () => {
    const physics = await PhysicsWorld.create(),
      terrain = new TerrainGenerator(config),
      tp = new TerrainPhysicsManager(physics, config),
      entry = data.network.entrances[0],
      [x, , z] = entry.position;
    const collider = physics.world.createCollider(
      RAPIER.ColliderDesc.trimesh(
        data.positions,
        data.indices,
        RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
      )
        .setTranslation(...data.network.origin)
        .setCollisionGroups(groups(Layers.terrain)),
    );
    for (let cz = Math.floor(z / 128) - 1; cz <= Math.floor(z / 128) + 1; cz++)
      for (
        let cx = Math.floor(x / 128) - 1;
        cx <= Math.floor(x / 128) + 1;
        cx++
      ) {
        const chunk = terrain.generateChunk(cx, cz, false);
        chunk.indices = cutCaveEntrances(
          chunk,
          cx,
          cz,
          128,
          data.network.entrances,
        );
        tp.add(`${cx},${cz}`, chunk, cx, cz);
      }
    const player = new PlayerController(physics, tp),
      idle = { x: 0, z: 0, sprint: false, crouch: false, jump: false };
    try {
      player.teleport(x - 3, 0.12, z);
      for (let i = 0; i < 60; i++)
        physics.advance(
          FIXED_DT,
          (dt) => player.step(dt, idle, 0),
          () => player.afterStep(),
        );
      for (let i = 0; i < 480; i++)
        physics.advance(
          FIXED_DT,
          (dt) => player.step(dt, { ...idle, x: 1 }, 0),
          () => player.afterStep(),
        );
      expect(player.position.x).toBeGreaterThan(x + 28);
      expect(player.position.y).toBeLessThan(-6);
      expect(player.position.y).toBeGreaterThan(-15);
      for (let i = 0; i < 540; i++)
        physics.advance(
          FIXED_DT,
          (dt) => player.step(dt, { ...idle, x: -1 }, 0),
          () => player.afterStep(),
        );
      expect(player.position.x).toBeLessThan(x);
      expect(player.position.y).toBeGreaterThan(0.5);
      expect(player.position.y).toBeLessThan(2);
    } finally {
      player.dispose();
      tp.dispose();
      physics.world.removeCollider(collider, false);
      physics.dispose();
    }
  }, 30000);
  it.each([
    [1, 2],
    [2, 3],
    [3, 7],
    [1, 8],
    [1, 10],
    [5, 1],
    [4, 5],
    [4, 6],
  ])(
    "traverses the tunnel %i → %i in both directions without becoming trapped",
    async (a, b) => {
      const physics = await PhysicsWorld.create(),
        terrain = new TerrainGenerator(config),
        field = new CaveField(data.network, terrain),
        player = new PlayerController(physics, { hasSupport: () => true }),
        edge = data.network.edges.find((e) => e.a === a && e.b === b)!,
        start = data.network.nodes[a],
        c = physics.world.createCollider(
          RAPIER.ColliderDesc.trimesh(
            data.positions,
            data.indices,
            RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
          )
            .setTranslation(...data.network.origin)
            .setCollisionGroups(groups(Layers.terrain)),
        ),
        idle = { x: 0, z: 0, sprint: false, crouch: false, jump: false };
      try {
        player.teleport(
          start.position[0],
          field.ground(
            start.position[0],
            start.position[2],
            start.position[1],
          ) + 0.12,
          start.position[2],
        );
        for (const route of [
          edge.points.slice(1),
          [...edge.points].reverse().slice(1),
        ])
          for (const p of route) {
            let steps = 0;
            while (
              Math.hypot(p[0] - player.position.x, p[2] - player.position.z) >
                1 &&
              steps++ < 500
            ) {
              const dx = p[0] - player.position.x,
                dz = p[2] - player.position.z,
                length = Math.hypot(dx, dz);
              physics.advance(
                FIXED_DT,
                (dt) =>
                  player.step(
                    dt,
                    { ...idle, x: dx / length, z: dz / length },
                    0,
                  ),
                () => player.afterStep(),
              );
            }
            expect(
              steps,
              `Blocked tunnel at ${p.join(",")} from ${player.position.toArray().join(",")} grounded=${player.grounded} normal=${JSON.stringify(player.controller.computedCollision(0)?.normal1)} ground=${JSON.stringify(physics.ground(player.position.x, player.position.z, player.position.y + 0.2)?.normal)} floor=${field.ground(player.position.x, player.position.z, p[1])}`,
            ).toBeLessThan(500);
          }
        expect(
          Math.hypot(
            player.position.x - start.position[0],
            player.position.z - start.position[2],
          ),
        ).toBeLessThan(1.2);
        expect(player.position.y).toBeGreaterThan(start.position[1] - 3);
      } finally {
        player.dispose();
        physics.world.removeCollider(c, false);
        physics.dispose();
      }
    },
    30000,
  );
});
