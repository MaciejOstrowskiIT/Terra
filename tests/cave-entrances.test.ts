import { beforeAll, describe, expect, it } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { defaultConfig } from "../src/world/types";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { generateCaveNetwork } from "../src/underground/CaveNetworkGenerator";
import {
  terrainAwareEntrances,
  entranceWorld,
  entranceFloor,
  entranceDistance,
  entranceElevation,
  entranceBounds,
} from "../src/underground/CaveEntrance";
import { rebuildEntranceSurface } from "../src/underground/CaveSurface";
import { CaveField } from "../src/underground/CaveField";
import { generateCaveData } from "../src/underground/CaveGeneration";
import { generateCaveMesh } from "../src/underground/CaveMeshGenerator";
import { terrainGeometry } from "../src/world/TerrainGeometry";
import {
  PhysicsWorld,
  groups,
  Layers,
  FIXED_DT,
} from "../src/physics/PhysicsWorld";
import { TerrainPhysicsManager } from "../src/physics/TerrainPhysicsManager";
import { PlayerController } from "../src/player/PlayerController";
import { restoreUnderground } from "../src/underground/UndergroundState";
import { emptyBuildings } from "../src/building/BuildingTypes";
import {
  entranceRockWeight,
  entranceBlocksDetail,
  entranceGrass,
} from "../src/underground/EntranceAppearance";
const config = {
  ...defaultConfig,
  seed: "cave-fixture",
  generatorVersion: 1 as const,
  caveVersion: 1 as const,
  caveEntranceVersion: 2 as const,
  heightScale: 100,
  amplitude: 0,
  seaLevel: -50,
  vegetationDensity: 0,
};
const terrain = new TerrainGenerator(config);
let data: NonNullable<ReturnType<typeof generateCaveData>>;
beforeAll(() => {
  data = generateCaveData(config, 0, 0)!;
}, 30000);
describe("terrain-aware cave entrances", () => {
  it("keeps the saved graph, ore IDs, mine and crate loot while regenerating only connectors", () => {
    const old = generateCaveData({ ...config, caveEntranceVersion: 1 }, 0, 0)!;
    expect(data.network.nodes).toEqual(old.network.nodes);
    expect(data.network.edges).toEqual(old.network.edges);
    expect(data.network.id).toBe(old.network.id);
    expect(data.ores).toEqual(old.ores);
    expect(data.mine).toEqual(old.mine);
    expect(data.crates).toEqual(old.crates);
    expect(generateCaveNetwork(new TerrainGenerator(config), 0, 0)).toEqual(
      data.network,
    );
    expect(data.network.entrances.every((e) => e.profile?.version === 2)).toBe(
      true,
    );
  });
  it("forms compact asymmetric mounds with zero deformation beyond their radius", () => {
    const e = data.network.entrances[0];
    expect(e.profile?.caveEntranceType).toBe("rocky_mound");
    const [x, z] = entranceWorld(e, 13),
      a = entranceWorld(e, 4, 6),
      b = entranceWorld(e, 4, -6),
      far = entranceWorld(e, 13, 40);
    expect(entranceElevation(e, x, z)).toBeGreaterThan(6);
    expect(entranceElevation(e, ...far)).toBe(0);
    expect(entranceElevation(e, ...a)).not.toBeCloseTo(
      entranceElevation(e, ...b),
      3,
    );
    const [px, pz] = entranceWorld(e, 0);
    expect(
      entranceDistance(e, px, e.profile!.floorStart + 1.6, pz),
    ).toBeLessThan(0);
  });
  it("keeps grass on gentle upper shelves and clears the actual opening rather than a rectangle", () => {
    const e = data.network.entrances[0],
      field = new CaveField(data.network, terrain),
      top = entranceWorld(e, 13, 0),
      path = entranceWorld(e, -3, 0),
      outside = entranceWorld(e, -16, 15);
    expect(entranceRockWeight(e, ...top)).toBeLessThan(0.3);
    expect(entranceBlocksDetail(e, ...top, "grass", field.height(...top))).toBe(
      false,
    );
    expect(
      entranceBlocksDetail(e, ...path, "grass", field.height(...path)),
    ).toBe(true);
    expect(
      entranceBlocksDetail(e, ...outside, "grass", field.height(...outside)),
    ).toBe(false);
  });
  it("places deterministic biome grass on the deformed ground, respecting density and the path", () => {
    const e = structuredClone(data.network.entrances[0]);
    e.profile!.vegetation = 1;
    const cx = Math.floor(e.position[0] / 128),
      cz = Math.floor(e.position[2] / 128),
      field = new CaveField({ ...data.network, entrances: [e] }, terrain),
      height = (x: number, z: number) => terrain.height(x, z),
      tufts = entranceGrass([e], cx, cz, 128, height, 1);
    expect(tufts.length).toBeGreaterThan(5);
    expect(tufts.length).toBeLessThanOrEqual(128);
    expect(entranceGrass([e], cx, cz, 128, height, 1)).toEqual(tufts);
    expect(entranceGrass([e], cx, cz, 128, height, 0)).toEqual([]);
    for (const tuft of tufts) {
      const x = tuft.x + cx * 128,
        z = tuft.z + cz * 128;
      expect(tuft.y).toBeCloseTo(field.height(x, z) - 0.04, 5);
      expect(entranceBlocksDetail(e, x, z, "grass", field.height(x, z))).toBe(
        false,
      );
    }
    e.profile!.vegetation = 0;
    expect(entranceGrass([e], cx, cz, 128, height, 1)).toEqual([]);
  });
  it("prefers an existing slope and faces downhill instead of flattening it", () => {
    const network = generateCaveNetwork(
        new TerrainGenerator({ ...config, caveEntranceVersion: 1 }),
        0,
        0,
      )!,
      end = network.nodes[0].position;
    const hillside = {
      config: { ...config },
      height: (x: number) => 0.25 * (x - end[0]),
      waterLevel: () => -100,
    } as unknown as TerrainGenerator;
    terrainAwareEntrances(network, hillside);
    const e = network.entrances[0];
    expect(e.profile?.caveEntranceType).toBe("hillside");
    expect(e.profile!.direction[0]).toBeGreaterThan(0.7);
    expect(entranceElevation(e, ...entranceWorld(e, 10))).toBe(0);
    expect(e.profile!.end).toEqual(end);
  });
  it("clips a curved aperture, leaves distant data unchanged, and restores the original buffers", () => {
    const e = data.network.entrances[0],
      cx = Math.floor(e.position[0] / 128),
      cz = Math.floor(e.position[2] / 128),
      chunk = terrain.generateChunk(cx, cz, false),
      p = chunk.positions,
      i = chunk.indices,
      original = new Float32Array(p);
    expect(
      rebuildEntranceSurface(
        chunk,
        cx,
        cz,
        128,
        data.network.entrances,
        (x, z) => terrain.height(x, z),
      ),
    ).toBe(true);
    expect(chunk.gridResolution).toBe(64);
    expect(chunk.positions.length).toBeGreaterThan(p.length);
    expect(chunk.positions.every(Number.isFinite)).toBe(true);
    const b = entranceBounds(e);
    for (let j = 0; j < p.length; j += 3) {
      const x = original[j] + cx * 128,
        z = original[j + 2] + cz * 128;
      if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1)
        expect(chunk.positions[j + 1]).toBe(original[j + 1]);
    }
    const g = terrainGeometry(chunk, 128);
    expect(Number.isFinite(g.boundingSphere!.radius)).toBe(true);
    g.dispose();
    const prepared = chunk.positions;
    expect(
      rebuildEntranceSurface(
        chunk,
        cx,
        cz,
        128,
        data.network.entrances,
        (x, z) => terrain.height(x, z),
      ),
    ).toBe(false);
    expect(chunk.positions).toBe(prepared);
    expect(
      rebuildEntranceSurface(chunk, cx, cz, 128, [], (x, z) =>
        terrain.height(x, z),
      ),
    ).toBe(true);
    expect(chunk.positions).toBe(p);
    expect(chunk.indices).toBe(i);
    const remote = terrain.generateChunk(10, 10, false),
      remoteP = remote.positions;
    expect(
      rebuildEntranceSurface(
        remote,
        10,
        10,
        128,
        data.network.entrances,
        (x, z) => terrain.height(x, z),
      ),
    ).toBe(false);
    expect(remote.positions).toBe(remoteP);
  });
  it("retains surface height and rim consistency at a chunk boundary", () => {
    const e = structuredClone(data.network.entrances[0]);
    e.position[0] = 124;
    e.position[2] = 64;
    e.profile!.direction = [1, 0];
    e.profile!.end = [158, -7.5, 64];
    e.length = 34;
    const a = terrain.generateChunk(0, 0, false),
      b = terrain.generateChunk(1, 0, false);
    for (const [c, x] of [
      [a, 0],
      [b, 1],
    ] as const)
      rebuildEntranceSurface(c, x, 0, 128, [e], (x, z) => terrain.height(x, z));
    for (let row = 0; row <= 64; row++)
      expect(a.positions[(row * 65 + 64) * 3 + 1]).toBe(
        b.positions[row * 65 * 3 + 1],
      );
    const edge = (c: typeof a, cx: number) =>
      [
        ...new Set(
          [...c.indices]
            .filter((i) => Math.abs(c.positions[i * 3] + cx * 128 - 128) < 1e-4)
            .map(
              (i) =>
                `${c.positions[i * 3 + 1].toFixed(3)},${c.positions[i * 3 + 2].toFixed(3)}`,
            ),
        ),
      ].sort();
    expect(edge(a, 0)).toEqual(edge(b, 1));
  });
  it.each([1, 2] as const)(
    "keeps actual generator v%i profiles covered and far LOD geometry bounded",
    (version) => {
      const t = new TerrainGenerator({
        ...defaultConfig,
        seed: "dupa2",
        generatorVersion: version,
        caveVersion: 1,
        caveEntranceVersion: 2,
      });
      let network;
      for (let z = -1; z <= 1 && !network; z++)
        for (let x = -1; x <= 1 && !network; x++)
          network = generateCaveNetwork(t, x, z);
      expect(network).toBeTruthy();
      const field = new CaveField(network!, t);
      for (const e of network!.entrances) {
        expect(e.profile).toBeDefined();
        const [x, z] = entranceWorld(e, e.length * 0.9),
          floor = entranceFloor(e, e.length * 0.9);
        expect(field.height(x, z)).toBeGreaterThan(floor + 4);
        expect(field.density(x, floor + 1.8, z)).toBeLessThan(-0.3);
        const cx = Math.floor(e.position[0] / 128),
          cz = Math.floor(e.position[2] / 128),
          c = t.generateChunk(cx, cz, false, 16);
        rebuildEntranceSurface(c, cx, cz, 128, network!.entrances, (x, z) =>
          t.height(x, z),
        );
        expect(c.positions.every(Number.isFinite)).toBe(true);
        expect(c.positions.length / 3).toBeLessThan(15000);
      }
    },
  );
  it("has headroom along each whole descending connector", () => {
    const field = new CaveField(data.network, terrain);
    for (const e of data.network.entrances)
      for (let u = -5; u <= e.length; u += 0.5) {
        const [x, z] = entranceWorld(e, u),
          y = entranceFloor(e, u);
        expect(
          field.density(x, y + 1.8, z),
          `headroom at ${e.id} / ${u}`,
        ).toBeLessThan(-0.2);
        expect(Math.abs(field.ground(x, z, y + 2) - y)).toBeLessThan(0.4);
      }
  });
  it.each(
    (["rocky_mound", "hillside"] as const).flatMap((kind) =>
      [false, true].map((staged) => ({ kind, staged })),
    ),
  )(
    "walks a real player capsule through a $kind entrance and back out (staged=$staged)",
    async ({ kind, staged }) => {
      const testTerrain = new TerrainGenerator(config),
        network = generateCaveNetwork(
          new TerrainGenerator({ ...config, caveEntranceVersion: 1 }),
          0,
          0,
        )!;
      if (kind === "hillside") {
        const endX = network.nodes[0].position[0];
        testTerrain.height = (x: number) => 0.25 * (x - endX);
        testTerrain.waterLevel = () => -100;
      }
      terrainAwareEntrances(network, testTerrain);
      expect(network.entrances[0].profile!.caveEntranceType).toBe(kind);
      const contents =
        kind === "hillside"
          ? {
              ...generateCaveMesh(new CaveField(network, testTerrain)),
              network,
            }
          : data;
      const physics = await PhysicsWorld.create(),
        tp = new TerrainPhysicsManager(
          physics,
          config,
          () => false,
          staged ? { activationBudgetMs: 1 } : undefined,
        ),
        e = contents.network.entrances[0],
        player = new PlayerController(physics, tp),
        shell = physics.world.createCollider(
          RAPIER.ColliderDesc.trimesh(
            contents.positions,
            contents.indices,
            RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
          )
            .setTranslation(...contents.network.origin)
            .setCollisionGroups(groups(Layers.terrain)),
        ),
        [sx, sz] = entranceWorld(e, -10),
        idle = { x: 0, z: 0, sprint: false, crouch: false, jump: false };
      try {
        if (staged) tp.update({ x: sx, z: sz });
        for (
          let z = Math.floor(sz / 128) - 1;
          z <= Math.floor(sz / 128) + 1;
          z++
        )
          for (
            let x = Math.floor(sx / 128) - 1;
            x <= Math.floor(sx / 128) + 1;
            x++
          ) {
            const c = testTerrain.generateChunk(x, z, false);
            if (kind === "hillside")
              for (let i = 0; i < c.positions.length; i += 3)
                c.positions[i + 1] = testTerrain.height(
                  c.positions[i] + x * 128,
                  c.positions[i + 2] + z * 128,
                );
            rebuildEntranceSurface(
              c,
              x,
              z,
              128,
              contents.network.entrances,
              (x, z) => testTerrain.height(x, z),
            );
            tp.add(`${x},${z}`, c, x, z);
          }
        if (staged) {
          let jobs = 0;
          while (tp.diagnostics.queued) {
            tp.update({ x: sx, z: sz });
            if (++jobs > 10000)
              throw Error("Cave surface collision did not settle");
          }
        }
        player.teleport(sx, testTerrain.height(sx, sz) + 1, sz);
        const route = [
          [-4, 0],
          [8, 0],
          [20, 0],
          [e.length, 0],
          [20, 0],
          [8, 0],
          [-4, 0],
          [-10, 0],
        ];
        for (const [u, v] of route) {
          const [x, z] = entranceWorld(e, u, v);
          let steps = 0;
          while (
            Math.hypot(x - player.position.x, z - player.position.z) > 0.8 &&
            steps++ < 650
          ) {
            if (staged) tp.update(player.position);
            const dx = x - player.position.x,
              dz = z - player.position.z,
              length = Math.hypot(dx, dz);
            physics.advance(
              FIXED_DT,
              (dt) =>
                player.step(dt, { ...idle, x: dx / length, z: dz / length }, 0),
              () => player.afterStep(),
            );
          }
          expect(
            steps,
            `blocked at ${u}: ${player.position.toArray()}`,
          ).toBeLessThan(650);
          expect(player.position.y).toBeGreaterThan(-13);
        }
        expect(player.position.y).toBeGreaterThan(
          testTerrain.height(sx, sz) + 0.1,
        );
      } finally {
        player.dispose();
        tp.dispose();
        physics.world.removeCollider(shell, false);
        physics.dispose();
      }
    },
    30000,
  );
  it("preserves structures when upgrading old entrance metadata and keeps the migration stable", () => {
    const buildings = emptyBuildings();
    buildings.pieces.push({
      id: "b:old",
      type: "foundation",
      position: [230, 0, 230],
      yaw: 0,
      health: 200,
      grounded: true,
      supportIds: [],
      doorOpen: false,
      lit: false,
    });
    const raw = {
        version: 1,
        blockedRegions: [],
        activatedRegions: ["0,0"],
        containers: { "c1:fixture:g1:0,0:crate:0": "b:crate" },
      },
      restored = restoreUnderground(raw, buildings);
    expect(restored.legacyEntranceRegions).toContain("0,0");
    expect(restoreUnderground(restored, buildings)).toEqual(restored);
    expect(restored.containers).toEqual(raw.containers);
    expect(
      generateCaveNetwork(
        new TerrainGenerator({
          ...config,
          caveLegacyEntranceRegions: restored.legacyEntranceRegions,
        }),
        0,
        0,
      )!.entrances[0].profile,
    ).toBeUndefined();
    expect(buildings.pieces[0].position).toEqual([230, 0, 230]);
  });
});
