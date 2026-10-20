import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Scene, Vector3, PerspectiveCamera } from "three/webgpu";
import RAPIER from "@dimforge/rapier3d-compat";
import { defaultConfig } from "../src/world/types";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { generateCaveNetwork } from "../src/underground/CaveNetworkGenerator";
import { CaveField } from "../src/underground/CaveField";
import { generateCaveData } from "../src/underground/CaveGeneration";
import { caveBiome, caveTint } from "../src/underground/CaveBiomeManager";
import { generateUndergroundResources } from "../src/underground/UndergroundResourceGenerator";
import { generateDungeon } from "../src/underground/DungeonGenerator";
import { restoreUnderground } from "../src/underground/UndergroundState";
import { UndergroundChunkManager } from "../src/underground/UndergroundChunkManager";
import { UndergroundWorldManager } from "../src/underground/UndergroundWorldManager";
import type {
  CaveData,
  CaveRequest,
  CaveResponse,
} from "../src/underground/CaveTypes";
import {
  PhysicsWorld,
  groups,
  Layers,
  FIXED_DT,
} from "../src/physics/PhysicsWorld";
import { TerrainPhysicsManager } from "../src/physics/TerrainPhysicsManager";
import { PlayerController } from "../src/player/PlayerController";
import { PlayerSpawnManager } from "../src/player/PlayerSpawnManager";
import {
  WorldMutationStore,
  IndexedDBMutationRepository,
  SAVE_VERSION,
  type MutationRepository,
  type ResourceMutation,
} from "../src/persistence/WorldMutationStore";
import { InventoryService } from "../src/inventory/InventoryService";
import { BuildingService } from "../src/building/BuildingService";
import { BuildingController } from "../src/building/BuildingController";
import { BuildingPhysics } from "../src/building/BuildingPhysics";
import type {
  BuildingPlacement,
  PlacementResult,
} from "../src/building/BuildingTypes";
import { emptyBuildings } from "../src/building/BuildingTypes";
import { ITEMS } from "../src/items/ItemRegistry";
import { recipeRegistry } from "../src/crafting/RecipeRegistry";
import { applyResourceHit } from "../src/resources/HarvestingRules";
import { ResourceTargeting } from "../src/resources/ResourceTargeting";
import { GatheringSystem } from "../src/resources/GatheringSystem";
import { TerrainChunk, DetailResources } from "../src/world/TerrainChunk";
import { World } from "../src/world/World";
import type { AnimalAudio } from "../src/wildlife/AnimalAudio";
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
}, 30000);

describe("underground generation and navigation invariants", () => {
  it("extracts identical buffers independently of cache visiting order", () => {
    generateCaveNetwork(new TerrainGenerator(config), -2, 1);
    const b = generateCaveData(config, 0, 0)!;
    expect(b.positions).toEqual(data.positions);
    expect(b.indices).toEqual(data.indices);
    expect(b.normals).toEqual(data.normals);
    expect(b.ores).toEqual(data.ores);
  });
  it("has unit normals pointing into the void, with real floors and overhanging ceilings", () => {
    const f = new CaveField(data.network, new TerrainGenerator(config)),
      o = data.network.origin;
    let floors = 0,
      ceilings = 0,
      correct = 0,
      total = 0;
    for (let i = 0; i < data.positions.length; i += 27) {
      const nx = data.normals[i],
        ny = data.normals[i + 1],
        nz = data.normals[i + 2];
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 4);
      if (ny > 0.8) floors++;
      if (ny < -0.8) ceilings++;
      const x = data.positions[i] + o[0],
        y = data.positions[i + 1] + o[1],
        z = data.positions[i + 2] + o[2];
      if (
        f.density(x + nx * 0.15, y + ny * 0.15, z + nz * 0.15) <
        f.density(x - nx * 0.15, y - ny * 0.15, z - nz * 0.15)
      )
        correct++;
      total++;
    }
    expect(floors).toBeGreaterThan(10);
    expect(ceilings).toBeGreaterThan(10);
    expect(correct / total).toBeGreaterThan(0.97);
  });
  it("keeps sparse block boundaries continuous and leaves solid macroregion boundaries", () => {
    const t = new TerrainGenerator(config),
      a = new CaveField(data.network, t),
      b = new CaveField(structuredClone(data.network), t);
    for (const n of data.network.nodes)
      for (const d of [-0.001, 0, 0.001]) {
        const x = Math.round(n.position[0] / 16) * 16 + d;
        expect(a.density(x, n.position[1], n.position[2])).toBe(
          b.density(x, n.position[1], n.position[2]),
        );
      }
    for (let y = -70; y < 0; y += 5)
      expect(a.density(512, y, 256)).toBeGreaterThan(0);
  });
  it("maintains tunnel clearance and a connected walking bypass around the shaft", () => {
    const f = new CaveField(data.network, new TerrainGenerator(config));
    for (const e of data.network.edges)
      for (const p of e.points) expect(f.density(...p)).toBeLessThan(-1.5);
    const seen = new Set([0]);
    for (let i = 0; i < data.network.nodes.length; i++)
      for (const e of data.network.edges.filter((e) => !e.shaft)) {
        if (seen.has(e.a)) seen.add(e.b);
        if (seen.has(e.b)) seen.add(e.a);
      }
    expect(seen.size).toBe(data.network.nodes.length);
  });
  it("connects multiple entrances and excludes regions protected by existing bases", () => {
    expect(data.network.entrances.length).toBe(2);
    expect(
      generateCaveNetwork(
        new TerrainGenerator({ ...config, caveBlockedRegions: ["0,0"] }),
        0,
        0,
      ),
    ).toBeNull();
    const f = new CaveField(data.network, new TerrainGenerator(config));
    for (const e of data.network.entrances)
      expect(
        f.density(e.position[0] + 16, e.position[1] - 2, e.position[2]),
      ).toBeLessThan(0);
  });
  it.each([1, 2] as const)(
    "preserves generator v%i heights and original surface buffers",
    (version) => {
      const a = new TerrainGenerator({
          ...defaultConfig,
          seed: "surface-compat",
          generatorVersion: version,
        }),
        b = new TerrainGenerator({
          ...defaultConfig,
          seed: "surface-compat",
          generatorVersion: version,
          caveVersion: 1,
        });
      for (const [x, z] of [
        [0, 0],
        [123, -456],
        [4000, 6000],
      ])
        expect(a.height(x, z)).toBe(b.height(x, z));
      expect(a.generateChunk(0, 0, false, 8)).toEqual(
        b.generateChunk(0, 0, false, 8),
      );
    },
  );
  it("uses climate, depth and geology with gradual color transitions", () => {
    expect(caveBiome(18, 15, 0.3)).toBe("Limestone Caves");
    expect(caveBiome(-8, 25, 0.3)).toBe("Frozen Caves");
    expect(caveBiome(18, 50, 0.3)).toBe("Deep Mineral Caves");
    expect(caveBiome(18, 20, 0.95)).toBe("Deep Mineral Caves");
    const a = caveTint(10, 35, 0.2),
      b = caveTint(10, 35.01, 0.2);
    a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(0.001));
  });
  it("keeps real v2 cave rooms beneath the surface rather than extruding through hillsides", () => {
    const t = new TerrainGenerator({
      ...defaultConfig,
      seed: "stage11-validated",
      generatorVersion: 2,
      caveVersion: 1,
    });
    let n;
    for (let z = -1; z <= 1 && !n; z++)
      for (let x = -1; x <= 1 && !n; x++) n = generateCaveNetwork(t, x, z);
    expect(n).toBeTruthy();
    for (const node of n!.nodes) {
      const roof = node.position[1] + node.radius * node.verticalScale;
      expect(
        t.height(node.position[0], node.position[2]) - roof,
        `Uncovered room ${node.id}`,
      ).toBeGreaterThan(0.5);
    }
  });
  it("places reproducible unique ores and decorations on cave floors", () => {
    const f = new CaveField(data.network, new TerrainGenerator(config)),
      again = generateUndergroundResources(f);
    expect(again.ores).toEqual(data.ores);
    expect(again.decorations).toEqual(data.decorations);
    expect(new Set(data.ores.map((o) => o.id)).size).toBe(data.ores.length);
    expect(new Set(data.ores.map((o) => o.kind)).size).toBeGreaterThan(2);
    for (const ore of data.ores)
      expect(
        f.density(ore.position[0], ore.position[1] + 0.6, ore.position[2]),
      ).toBeLessThan(0);
  });
  it("requires mining tiers and awards exactly one deposit yield", () => {
    const ore = data.ores.find((o) => o.kind === "iron-ore")!,
      address = {
        id: ore.id,
        kind: "rock" as const,
        ore: ore.kind,
        chunkX: 0,
        chunkZ: 0,
      };
    expect(applyResourceHit(address, undefined, ITEMS.hands)).toBeNull();
    expect(
      applyResourceHit(address, undefined, ITEMS["stone-pickaxe"]),
    ).toBeNull();
    let state: ResourceMutation | undefined,
      reward = 0;
    for (let i = 0; i < 20; i++) {
      const hit = applyResourceHit(address, state, ITEMS["reinforced-pickaxe"]);
      if (hit) {
        state = hit.mutation;
        reward += hit.reward;
      }
    }
    expect(state?.removed).toBe(true);
    expect(reward).toBe(14);
    expect(
      applyResourceHit(address, state, ITEMS["reinforced-pickaxe"]),
    ).toBeNull();
  });
  it("registers the specified torch recipe and hotbar equipment", () => {
    expect(recipeRegistry.get("torch")?.ingredients).toEqual([
      { itemId: "wood", quantity: 3 },
      { itemId: "fiber", quantity: 2 },
    ]);
    expect(ITEMS.torch.equipment?.model).toBe("torch");
    expect(ITEMS.torch.placeable?.kind).toBe("torch");
    expect(ITEMS["reinforced-pickaxe"].miningTier).toBe(2);
  });
  it("generates deterministic mine frames, tracks, lanterns and crates", () => {
    const mine = generateDungeon(
      new CaveField(data.network, new TerrainGenerator(config)),
    );
    expect(mine.crates).toEqual(data.crates);
    expect(mine.mine).toEqual(data.mine);
    expect(data.crates.length).toBe(3);
    for (const kind of ["beam", "rail", "sleeper", "lantern"])
      expect(data.mine.some((p) => p.kind === kind)).toBe(true);
  });
  it("clips level shallow pools to rock boundaries", () => {
    expect(data.water.length).toBeGreaterThan(0);
    const f = new CaveField(data.network, new TerrainGenerator(config)),
      o = data.network.origin;
    for (let i = 0; i < data.water.length; i += 9) {
      expect(data.water[i + 1]).toBe(data.water[i + 4]);
      expect(data.water[i + 1]).toBe(data.water[i + 7]);
      const x =
          (data.water[i] + data.water[i + 3] + data.water[i + 6]) / 3 + o[0],
        z =
          (data.water[i + 2] + data.water[i + 5] + data.water[i + 8]) / 3 +
          o[2],
        y = data.water[i + 1] + o[1];
      expect(f.density(x, y, z)).toBeLessThan(0.04);
      expect(y - f.ground(x, z, y)).toBeLessThan(0.6);
    }
  });
  it("restores a player on the actual cave floor below sea elevation", async () => {
    const physics = await PhysicsWorld.create(),
      terrain = new TerrainGenerator(config),
      tp = new TerrainPhysicsManager(physics, config),
      player = new PlayerController(physics, tp),
      spawn = new PlayerSpawnManager(physics, tp, player),
      n = data.network.nodes[6],
      f = new CaveField(data.network, terrain),
      floor = f.ground(n.position[0], n.position[2], n.position[1]),
      c = physics.world.createCollider(
        RAPIER.ColliderDesc.trimesh(
          data.positions,
          data.indices,
          RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
        )
          .setTranslation(...data.network.origin)
          .setCollisionGroups(groups(Layers.terrain)),
      );
    try {
      spawn.undergroundStatus = () => "ready";
      spawn.begin(terrain, false, [n.position[0], floor + 0.1, n.position[2]]);
      for (
        let z = Math.floor(spawn.anchor.z / 128) - 1;
        z <= Math.floor(spawn.anchor.z / 128) + 1;
        z++
      )
        for (
          let x = Math.floor(spawn.anchor.x / 128) - 1;
          x <= Math.floor(spawn.anchor.x / 128) + 1;
          x++
        )
          tp.add(`${x},${z}`, terrain.generateChunk(x, z, false), x, z);
      physics.world.step();
      expect(spawn.trySpawn()).toBe(true);
      expect(player.position.y).toBeLessThan(config.seaLevel);
      expect(player.position.y).toBeGreaterThan(floor);
    } finally {
      player.dispose();
      tp.dispose();
      physics.world.removeCollider(c, false);
      physics.dispose();
    }
  });
  it("blocks the existing player capsule at cave walls and ceilings", async () => {
    const physics = await PhysicsWorld.create(),
      player = new PlayerController(physics, { hasSupport: () => true }),
      n = data.network.nodes[0],
      f = new CaveField(data.network, new TerrainGenerator(config)),
      floor = f.ground(n.position[0], n.position[2], n.position[1]),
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
      player.teleport(n.position[0], floor + 0.1, n.position[2]);
      for (let i = 0; i < 240; i++)
        physics.advance(
          FIXED_DT,
          (dt) => player.step(dt, { ...idle, z: 1, jump: i === 60 }, 0),
          () => player.afterStep(),
        );
      expect(Math.abs(player.position.z - n.position[2])).toBeLessThan(4.5);
      expect(player.position.y).toBeGreaterThan(floor - 0.5);
      expect(player.position.y).toBeLessThan(n.position[1] + 2);
    } finally {
      player.dispose();
      physics.world.removeCollider(c, false);
      physics.dispose();
    }
  });
});

class FakeCaveWorker {
  onmessage: ((event: MessageEvent<CaveResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  jobs: CaveRequest[] = [];
  terminated = false;
  postMessage(job: CaveRequest): void {
    this.jobs.push(job);
  }
  terminate(): void {
    this.terminated = true;
  }
  respond(job: CaveRequest, payload = data): void {
    this.onmessage?.({
      data: { id: job.id, epoch: job.epoch, x: job.x, z: job.z, data: payload },
    } as MessageEvent<CaveResponse>);
  }
}
describe("underground async streaming", () => {
  it("bounds concurrency and rejects obsolete results during fast travel", () => {
    const workers: FakeCaveWorker[] = [],
      stream = new UndergroundChunkManager(
        () => config,
        () => {
          const w = new FakeCaveWorker();
          workers.push(w);
          return w as unknown as Worker;
        },
      ),
      ready = vi.fn();
    stream.onReady = ready;
    try {
      stream.setWanted(
        [
          { x: 0, z: 0 },
          { x: 1, z: 0 },
          { x: 2, z: 0 },
        ],
        new Set(),
      );
      expect(workers[0].jobs.length).toBe(1);
      const old = workers[0].jobs[0];
      stream.setWanted([{ x: 20, z: -20 }], new Set());
      workers[0].respond(old);
      stream.pump();
      expect(ready).not.toHaveBeenCalled();
      expect(workers[0].jobs[1]).toMatchObject({ x: 20, z: -20 });
      workers[0].respond(workers[0].jobs[1]);
      stream.pump();
      expect(ready).toHaveBeenCalledOnce();
    } finally {
      stream.dispose();
    }
    expect(workers.every((w) => w.terminated)).toBe(true);
  });
  it("rejects reset-world responses and releases queued buffers", () => {
    const workers: FakeCaveWorker[] = [],
      stream = new UndergroundChunkManager(
        () => config,
        () => {
          const w = new FakeCaveWorker();
          workers.push(w);
          return w as unknown as Worker;
        },
      ),
      ready = vi.fn();
    stream.onReady = ready;
    stream.setWanted([{ x: 0, z: 0 }], new Set());
    const old = workers[0].jobs[0];
    stream.reset();
    workers[0].respond(old);
    stream.pump();
    expect(ready).not.toHaveBeenCalled();
    stream.dispose();
    expect(stream.queued).toBe(0);
  });
});

describe("underground persistence", () => {
  it("protects old bases and rejects unsupported cave metadata", () => {
    const b = new BuildingService(new InventoryService()),
      old = emptyBuildings();
    old.pieces.push({
      id: "b1:old:1",
      type: "foundation",
      position: [500, 50, 500],
      yaw: 0,
      health: 200,
      grounded: true,
      supportIds: [],
      doorOpen: false,
      lit: false,
    });
    const before = structuredClone(old),
      state = restoreUnderground(undefined, old);
    expect(state.blockedRegions).toContain("0,0");
    expect(state.blockedRegions).toContain("1,1");
    expect(old).toEqual(before);
    b.restore(old, "old");
    expect(b.pieces.size).toBe(1);
    expect(restoreUnderground(state, old)).toEqual(state);
    expect(() => restoreUnderground({ version: 999 }, old)).toThrow(
      "Unsupported cave",
    );
  });
  it("persists depleted ore, torches, underground position and transferred dungeon loot atomically", async () => {
    const repository = await IndexedDBMutationRepository.open(
        "stage11-persistence",
      ),
      store = new WorldMutationStore(repository, 60000);
    try {
      await store.loadSeed("cave-fixture", {
        ...defaultConfig,
        generatorVersion: 1,
      });
      store.inventory.add("torch", 2);
      const torch = store.buildings.place(
        {
          type: "torch",
          position: [110, -60, 120],
          yaw: 0,
          grounded: true,
          supportIds: [],
        },
        () => ({ ok: true }),
      );
      expect(torch.ok, torch.error).toBe(true);
      const ore = data.ores.find((o) => o.kind === "copper-ore")!,
        address = {
          id: ore.id,
          kind: "rock" as const,
          ore: ore.kind,
          chunkX: 0,
          chunkZ: 0,
        };
      let previous: ResourceMutation | undefined;
      for (let i = 0; i < 10; i++) {
        const hit = applyResourceHit(address, previous, ITEMS["stone-pickaxe"]);
        if (hit) {
          expect(store.commitHit(hit.mutation, hit.material, hit.reward)).toBe(
            true,
          );
          previous = hit.mutation;
        }
      }
      const crate = data.crates[0],
        id = store.buildings.createDungeonCrate(crate.position, crate.loot);
      store.underground.containers[crate.id] = id;
      store.buildings.touch();
      const slot = store.buildings
        .get(id)!
        .container!.slots.findIndex((a) => a?.itemId === "wood");
      expect(store.buildings.quickTransfer(id, "container", slot).ok).toBe(
        true,
      );
      const contents = structuredClone(store.buildings.get(id)!.container);
      store.playerPosition = [110, -60, 120];
      store.survival.onChange();
      await store.flush();
      await store.loadSeed("other");
      expect(store.underground.containers).toEqual({});
      expect(store.isRemoved(ore.id)).toBe(false);
      await store.loadSeed("cave-fixture");
      expect(store.isRemoved(ore.id)).toBe(true);
      expect(store.inventory.count("copper-ore")).toBe(12);
      expect(store.buildings.get(torch.id!)?.type).toBe("torch");
      expect(store.buildings.get(id)?.container).toEqual(contents);
      expect(store.playerPosition).toEqual([110, -60, 120]);
      expect(store.underground.containers[crate.id]).toBe(id);
      const saved = store.snapshot();
      expect(saved.version).toBe(SAVE_VERSION);
      expect(saved.underground?.version).toBe(1);
      expect(JSON.stringify(saved)).not.toContain("normals");
      expect(JSON.stringify(saved)).not.toContain("Float32Array");
    } finally {
      store.dispose();
    }
  });
  it.each([1, 2] as const)(
    "migrates Stage 10 data while retaining generator v%i and weather",
    async (version) => {
      const repository = await IndexedDBMutationRepository.open(
          `stage11-legacy-${version}`,
        ),
        store = new WorldMutationStore(repository, 60000);
      try {
        await store.loadSeed("legacy", {
          ...defaultConfig,
          generatorVersion: version,
        });
        store.inventory.add("wood", 100);
        const base = store.buildings.place(
          {
            type: "foundation",
            position: [500, 50, 500],
            yaw: 0,
            grounded: true,
            supportIds: [],
          },
          () => ({ ok: true }),
        );
        store.weather.advance(1234);
        const legacy = {
          ...store.snapshot(),
          version: 8,
          underground: undefined,
        };
        await store.loadSeed("elsewhere");
        await repository.save(legacy as never);
        await store.loadSeed("legacy");
        expect(store.generation.version).toBe(version);
        expect(store.weather.time).toBe(1234);
        expect(store.buildings.get(base.id!)?.position).toEqual([500, 50, 500]);
        expect(store.underground.blockedRegions).toContain("0,0");
        expect(store.inventory.count("wood")).toBe(70);
      } finally {
        store.dispose();
      }
    },
  );
});

describe("live cave lifecycle and environmental integration", () => {
  afterEach(() => vi.unstubAllGlobals());
  const setup = async () => {
    const workers: FakeCaveWorker[] = [];
    vi.stubGlobal(
      "Worker",
      class extends FakeCaveWorker {
        constructor() {
          super();
          workers.push(this);
        }
      },
    );
    vi.stubGlobal("document", {
      createElement: () => ({
        hidden: false,
        textContent: "",
        id: "",
        remove() {},
      }),
      body: { append() {} },
    });
    const repository: MutationRepository = {
        load: async () => undefined,
        save: async () => {},
        delete: async () => {},
        close() {},
      },
      store = new WorldMutationStore(repository, 60000);
    await store.loadSeed("cave-fixture", {
      ...defaultConfig,
      generatorVersion: 1,
    });
    const scene = new Scene(),
      physics = await PhysicsWorld.create(),
      terrain = new TerrainGenerator(config),
      tp = new TerrainPhysicsManager(physics, config),
      chunks = new Map<string, TerrainChunk>(),
      world = {
        scene,
        config: { ...config },
        generator: terrain,
        underground: 0,
        chunks: {
          chunks,
          distantChunks: new Map(),
          prepareData: () => {},
          refreshDetails: () => {},
        },
      } as unknown as World,
      assets = new DetailResources();
    const audio = {
        audioContext: null,
        output: null,
      } as unknown as AnimalAudio,
      manager = new UndergroundWorldManager(world, physics, tp, store, audio),
      camera = new PerspectiveCamera(),
      e = data.network.entrances[0],
      position = new Vector3(e.position[0] - 3, 1, e.position[2]);
    camera.position.copy(position);
    const x = Math.floor(e.position[0] / 128),
      z = Math.floor(e.position[2] / 128),
      chunkData = terrain.generateChunk(x, z, false),
      key = `${x},${z}`;
    world.chunks.prepareData(chunkData, x, z);
    const chunk = new TerrainChunk(
      chunkData,
      x,
      z,
      128,
      manager.assets.ore,
      assets,
    );
    chunks.set(key, chunk);
    scene.add(chunk.group);
    tp.add(key, chunkData, x, z);
    const tick = (p = position) => {
      camera.position.copy(p);
      manager.update(0.5, p, camera, 12, 20, true);
      physics.world.step();
    };
    tick();
    const job = workers.at(-1)!.jobs[0];
    expect(job).toBeDefined();
    workers.at(-1)!.respond(job);
    tick();
    const cleanup = () => {
      manager.dispose();
      for (const c of chunks.values()) c.dispose();
      tp.dispose();
      assets.dispose();
      physics.dispose();
      store.dispose();
    };
    return {
      manager,
      world,
      physics,
      store,
      position,
      camera,
      chunkData,
      terrain,
      tick,
      cleanup,
      workers,
    };
  };
  it("opens surface collision only with a loaded cave and restores the cap before eviction", async () => {
    const s = await setup();
    try {
      const e = data.network.entrances[0],
        base = s.terrain.generateChunk(
          Math.floor(e.position[0] / 128),
          Math.floor(e.position[2] / 128),
          false,
        );
      expect(s.manager.regions.size).toBe(1);
      expect(s.chunkData.indices.length).toBeLessThan(base.indices.length);
      const count = s.physics.colliderCount;
      expect(count).toBeGreaterThan(10);
      s.tick(new Vector3(5000, 1, 5000));
      expect(s.manager.regions.size).toBe(0);
      expect(s.chunkData.indices).toEqual(base.indices);
      expect(s.physics.colliderCount).toBeLessThan(count);
    } finally {
      s.cleanup();
    }
  });
  it("pins occupied networks, reuses ore buffers and never regenerates crate loot", async () => {
    const s = await setup();
    try {
      const n = data.network.nodes[2],
        p = new Vector3(...n.position),
        region = s.manager.regions.get("0,0")!,
        geometry = region.mesh.geometry,
        matrices = region.resourceMeshes.map((m) => m.instanceMatrix.array);
      s.tick(p);
      const pieces = s.store.buildings.pieces.size;
      expect(pieces).toBe(3);
      for (let i = 0; i < 80; i++) s.tick(p);
      expect(s.manager.regions.get("0,0")).toBe(region);
      expect(region.mesh.geometry).toBe(geometry);
      region.resourceMeshes.forEach((m, i) =>
        expect(m.instanceMatrix.array).toBe(matrices[i]),
      );
      expect(s.store.buildings.pieces.size).toBe(pieces);
      expect(Object.keys(s.store.underground.containers).length).toBe(3);
      expect(s.manager.diagnostics.memoryMiB).toBeLessThan(8);
    } finally {
      s.cleanup();
    }
  });
  it("mines real cave instances through existing ray targeting, inventory and tool durability", async () => {
    const s = await setup(),
      player = new PlayerController(s.physics, { hasSupport: () => true });
    try {
      const region = s.manager.regions.get("0,0")!,
        ore = region.data.ores.find((o) => o.kind === "copper-ore")!;
      s.store.inventory.add("stone-pickaxe", 1);
      const slot = s.store.inventory.slots.findIndex(
        (a) => a?.itemId === "stone-pickaxe",
      );
      s.store.inventory.move(slot, 30);
      s.store.selectSlot(0);
      const node = data.network.nodes.reduce((a, b) =>
          Math.hypot(
            a.position[0] - ore.position[0],
            a.position[2] - ore.position[2],
          ) <
          Math.hypot(
            b.position[0] - ore.position[0],
            b.position[2] - ore.position[2],
          )
            ? a
            : b,
        ),
        dx = node.position[0] - ore.position[0],
        dz = node.position[2] - ore.position[2],
        length = Math.hypot(dx, dz);
      s.camera.position.set(
        ore.position[0] + (dx / length) * 2,
        ore.position[1] + 1,
        ore.position[2] + (dz / length) * 2,
      );
      s.camera.lookAt(
        ore.position[0],
        ore.position[1] + ore.scale * 0.3,
        ore.position[2],
      );
      s.camera.updateMatrixWorld();
      s.physics.world.step();
      const target = new ResourceTargeting(
        s.camera,
        s.physics,
        {
          resourceForCollider: (handle) => {
            for (const [id, c] of region.oreColliders)
              if (c.handle === handle) return id;
          },
        },
        s.world.chunks.chunks,
        () => 128,
      );
      target.extras = () => s.manager.regions.values();
      target.update(player.collider);
      expect(target.target?.resource.id).toBe(ore.id);
      const feedback = {
          hit: vi.fn(),
          destroy: vi.fn(),
          clear() {},
          dropChunk() {},
          update() {},
        },
        gathering = new GatheringSystem(
          s.store,
          target,
          { removeResource: (id) => region.hideResource(id) },
          feedback,
          (v) => s.camera.getWorldDirection(v),
        );
      for (let i = 0; i < 4; i++)
        expect(gathering.strike(i, player.collider)).toBe(true);
      expect(s.store.isRemoved(ore.id)).toBe(true);
      expect(s.store.inventory.count("copper-ore")).toBe(12);
      expect(s.store.inventory.get(30)?.durability).toBe(96);
      expect(region.oreColliders.has(ore.id)).toBe(false);
      expect(feedback.destroy).toHaveBeenCalledOnce();
    } finally {
      player.dispose();
      s.cleanup();
    }
  });
  it("excludes weather exposure, applies cave temperatures and preserves campfire warmth", async () => {
    const s = await setup();
    try {
      const n = data.network.nodes[3],
        environment = {
          position: [...n.position] as [number, number, number],
          temperature: -30,
          heat: 15,
          sheltered: false,
          inWater: true,
          moving: false,
          sprinting: false,
          weatherWetting: 12,
          windChill: 10,
        },
        cave = s.manager.environment(environment);
      expect(cave.sheltered).toBe(true);
      expect(cave.windChill).toBe(0);
      expect(cave.weatherWetting).toBe(0);
      expect(cave.temperature).toBeGreaterThan(-20);
      expect(cave.heat).toBe(15);
      s.tick(new Vector3(...n.position));
      expect(s.world.underground).toBe(1);
      expect(
        s.manager.excludeWildlife(
          data.network.entrances[0].position[0] + 10,
          data.network.entrances[0].position[2],
        ),
      ).toBe(true);
    } finally {
      s.cleanup();
    }
  });
  it("places torches and campfires using cave-floor queries below the ceiling", async () => {
    const s = await setup(),
      player = new PlayerController(s.physics, { hasSupport: () => true }),
      buildingPhysics = new BuildingPhysics(s.physics, s.store.buildings);
    try {
      const n = data.network.nodes[1],
        prototype = BuildingController.prototype as unknown as {
          validate(this: unknown, p: BuildingPlacement): PlacementResult;
          terrainSamples(this: unknown, p: BuildingPlacement): unknown;
        },
        context = {
          camera: s.camera,
          world: { physics: buildingPhysics },
          player,
          terrain: { hasSupport: () => true },
          seaLevel: () => -Infinity,
          service: s.store.buildings,
          additionalValidation: () => ({ ok: true }),
          terrainSamples: prototype.terrainSamples,
        };
      for (const type of ["torch", "campfire"] as const) {
        s.store.inventory.add(type, 1);
        let candidate: BuildingPlacement | undefined;
        for (let dx = -2; dx <= 2 && !candidate; dx += 0.5)
          for (let dz = -2; dz <= 2 && !candidate; dz += 0.5) {
            const x = n.position[0] + dx,
              z = n.position[2] + dz,
              hit = s.physics.ground(x, z, n.position[1]);
            if (!hit) continue;
            const y = n.position[1] - hit.timeOfImpact + 0.01,
              p: BuildingPlacement = {
                type,
                position: [x, y, z],
                yaw: 0,
                grounded: true,
                supportIds: [],
              },
              samples = prototype.terrainSamples.call(context, p) as {
                height: number;
              }[];
            if (!samples.length) continue;
            p.position[1] = Math.max(...samples.map((s) => s.height)) + 0.01;
            s.camera.position.set(x, p.position[1] + 1.6, z + 2);
            if (prototype.validate.call(context, p).ok) candidate = p;
          }
        expect(
          candidate,
          `No usable ${type} site on chamber floor`,
        ).toBeDefined();
        const p = candidate!,
          result = s.store.buildings.place(p, () =>
            prototype.validate.call(context, p),
          );
        expect(result.ok, result.error).toBe(true);
      }
    } finally {
      buildingPhysics.clear();
      player.dispose();
      s.cleanup();
    }
  });
  it("hides surface ocean and river sheets underground while retaining cave-local water", () => {
    vi.stubGlobal("Worker", FakeCaveWorker);
    vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
    const scene = new Scene(),
      world = new World(scene, config),
      assets = new DetailResources(),
      camera = new PerspectiveCamera(),
      d = world.generator.generateChunk(0, 0, false);
    d.waterPositions = new Float32Array([0, 1, 0, 0, 1, 2, 2, 1, 0]);
    const chunk = new TerrainChunk(
      d,
      0,
      0,
      128,
      world.chunks.material,
      assets,
      config.seed,
      () => false,
      () => false,
      1,
      world.chunks.waterMaterial,
    );
    world.chunks.chunks.set("0,0", chunk);
    scene.add(chunk.group);
    try {
      world.underground = 1;
      world.update(camera, 12);
      const river = chunk.group.children.find((m) => m !== chunk.terrainMesh)!;
      expect(river.visible).toBe(false);
      const ocean = scene.children.find(
        (m) =>
          (m as unknown as { geometry?: { parameters?: { width?: number } } })
            .geometry?.parameters?.width === 20000,
      )!;
      expect(ocean.visible).toBe(false);
      world.underground = 0;
      world.update(camera, 12);
      expect(river.visible).toBe(true);
      expect(ocean.visible).toBe(true);
    } finally {
      world.dispose();
      assets.dispose();
    }
  });
  it("disposes cave colliders, pooled lights, ore batches and workers", async () => {
    const s = await setup();
    try {
      const dispose = vi.fn();
      s.manager.regions
        .get("0,0")!
        .mesh.geometry.addEventListener("dispose", dispose);
      s.manager.dispose();
      expect(dispose).toHaveBeenCalledOnce();
      expect(s.manager.regions.size).toBe(0);
      expect(s.workers.every((w) => w.terminated)).toBe(true);
      expect(s.physics.colliderCount).toBe(1);
    } finally {
      for (const c of s.world.chunks.chunks.values()) c.dispose();
      s.physics.dispose();
      s.store.dispose();
    }
  });
});
