import { afterEach, beforeEach, describe, expect, it } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { LineSegments, PerspectiveCamera, Scene, Vector3 } from "three/webgpu";
import {
  FIXED_DT,
  groups,
  Layers,
  PhysicsWorld,
} from "../src/physics/PhysicsWorld";
import { TerrainPhysicsManager } from "../src/physics/TerrainPhysicsManager";
import { PhysicsDebugView } from "../src/physics/PhysicsDebugView";
import {
  PlayerController,
  type MovementInput,
} from "../src/player/PlayerController";
import { PlayerStats } from "../src/player/PlayerStats";
import {
  findSpawnCandidates,
  PlayerSpawnManager,
} from "../src/player/PlayerSpawnManager";
import { InteractionSystem } from "../src/interaction/InteractionSystem";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { defaultConfig as worldDefaults } from "../src/world/types";
const defaultConfig = { ...worldDefaults, generatorVersion: 1 as const };

const idle: MovementInput = {
  x: 0,
  z: 0,
  jump: false,
  crouch: false,
  sprint: false,
};
describe("fixed-step Rapier character and terrain lifecycle", () => {
  let physics: PhysicsWorld,
    terrain: TerrainPhysicsManager,
    player: PlayerController;
  const config = {
    ...defaultConfig,
    resolution: 8,
    amplitude: 0,
    vegetationDensity: 0,
    seaLevel: -10,
  };
  beforeEach(async () => {
    physics = await PhysicsWorld.create();
    terrain = new TerrainPhysicsManager(physics, config);
    const generator = new TerrainGenerator(config);
    for (let z = -1; z <= 1; z++)
      for (let x = -1; x <= 1; x++)
        terrain.add(`${x},${z}`, generator.generateChunk(x, z), x, z);
    physics.world.step();
    player = new PlayerController(physics, terrain);
    player.teleport(10, 0.15, 10);
  });
  afterEach(() => {
    player.dispose();
    terrain.dispose();
    physics.dispose();
  });
  const simulate = (
    get: () => { physics: PhysicsWorld; player: PlayerController },
    frames: number,
    input = idle,
    dt = FIXED_DT,
  ) => {
    const { physics, player } = get();
    for (let i = 0; i < frames; i++)
      physics.advance(
        dt,
        (fixed) => player.step(fixed, input, 0),
        () => player.afterStep(),
      );
  };
  const run = (frames: number, input = idle, dt = FIXED_DT) =>
    simulate(() => ({ physics, player }), frames, input, dt);

  it("keeps local collision focus valid after radius changes, resets and multi-player updates", () => {
    const generator = new TerrainGenerator(config);
    terrain.update({ x: 10, z: 10 });
    terrain.add("2,0", generator.generateChunk(2, 0), 2, 0);
    expect(terrain.hasSupport(2.5 * config.chunkSize, 10)).toBe(false);
    terrain.setLocalSimulationDistance(256);
    terrain.update({ x: 10, z: 10 });
    expect(terrain.hasSupport(2.5 * config.chunkSize, 10)).toBe(true);
    terrain.setLocalSimulationDistance(160);
    terrain.updateMany([
      { x: 10, z: 10 },
      { x: 2.5 * config.chunkSize, z: 10 },
    ]);
    expect(terrain.hasSupport(2.5 * config.chunkSize, 10)).toBe(true);
    terrain.update({ x: 10, z: 10 });
    expect(terrain.hasSupport(2.5 * config.chunkSize, 10)).toBe(false);
    terrain.reset();
    terrain.update({ x: -1, z: -1 });
    terrain.add("-2,-2", generator.generateChunk(-2, -2), -2, -2);
    expect(
      terrain.hasSupport(-1.5 * config.chunkSize, -1.5 * config.chunkSize),
    ).toBe(true);
    terrain.update({ x: config.chunkSize, z: config.chunkSize });
    expect(
      terrain.hasSupport(-1.5 * config.chunkSize, -1.5 * config.chunkSize),
    ).toBe(false);
  });

  it("lands on the actual terrain mesh and remains grounded without height teleporting", () => {
    run(120);
    expect(player.grounded).toBe(true);
    expect(player.position.y).toBeCloseTo(0.925, 2);
    const y = player.position.y;
    run(120);
    expect(Math.abs(player.position.y - y)).toBeLessThan(0.002);
  });
  it("jumps once and cannot jump again in midair", () => {
    run(90);
    const start = player.position.y;
    run(1, { ...idle, jump: true });
    run(10);
    const velocity = player.verticalVelocity,
      stamina = player.stats.stamina;
    run(1, { ...idle, jump: true });
    expect(player.verticalVelocity).toBeLessThan(velocity);
    expect(player.stats.stamina).toBe(stamina);
    expect(player.position.y).toBeGreaterThan(start + 0.5);
    run(150);
    expect(player.grounded).toBe(true);
    expect(player.position.y).toBeCloseTo(start, 2);
  });
  it("stops horizontal travel immediately when movement is released on the ground", () => {
    run(90);
    run(60, { ...idle, x: 1 });
    const start = player.position.clone();
    run(1);
    expect(
      Math.hypot(player.position.x - start.x, player.position.z - start.z),
    ).toBeLessThan(0.001);
    expect(player.horizontalSpeed).toBeLessThan(0.001);
  });
  it.each([15, 30, 40])(
    "does not creep downhill while standing on a %s degree slope",
    (degrees) => {
      const angle = (degrees * Math.PI) / 180;
      physics.world.createCollider(
        RAPIER.ColliderDesc.cuboid(15, 0.2, 15)
          .setTranslation(10, 3, 10)
          .setRotation({
            x: 0,
            y: 0,
            z: Math.sin(angle / 2),
            w: Math.cos(angle / 2),
          })
          .setCollisionGroups(groups(Layers.terrain)),
      );
      physics.world.step();
      player.teleport(10, 4, 10);
      run(120);
      expect(player.grounded).toBe(true);
      const start = player.position.clone();
      run(600);
      expect(
        Math.hypot(player.position.x - start.x, player.position.z - start.z),
      ).toBeLessThan(0.005);
      run(30, { ...idle, x: 1 });
      expect(player.position.x).toBeGreaterThan(start.x + 0.5);
    },
  );
  it("blocks a solid wall instead of walking through it", () => {
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(4, 2, 0.3)
        .setTranslation(10, 2, 7)
        .setCollisionGroups(groups(Layers.obstacle)),
    );
    run(90);
    run(180, { ...idle, z: -1 });
    expect(player.position.z).toBeGreaterThan(7.65);
    expect(player.position.z).toBeLessThan(8);
    expect(player.position.y).toBeCloseTo(0.925, 2);
  });
  it("steps over a small solid obstacle", () => {
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(1, 0.1, 0.4)
        .setTranslation(10, 0.1, 7)
        .setCollisionGroups(groups(Layers.obstacle)),
    );
    run(90);
    let maxY = player.position.y;
    for (let i = 0; i < 120; i++) {
      run(1, { ...idle, z: -1 });
      maxY = Math.max(maxY, player.position.y);
    }
    expect(player.position.z).toBeLessThan(6);
    expect(maxY).toBeGreaterThan(1.05);
  });
  it("does not climb a 60-degree terrain ramp", () => {
    const vertices = new Float32Array([
      7, 0, 8, 13, 0, 8, 7, 10.3923, 2, 13, 10.3923, 2,
    ]);
    physics.world.createCollider(
      RAPIER.ColliderDesc.trimesh(
        vertices,
        new Uint32Array([0, 1, 2, 1, 3, 2]),
      ).setCollisionGroups(groups(Layers.terrain)),
    );
    run(90);
    run(180, { ...idle, z: -1 });
    expect(player.position.z).toBeGreaterThan(7.5);
    expect(player.position.y).toBeLessThan(1.3);
  });
  it("cleans up generated tree and rock colliders along with their terrain", () => {
    const data = new TerrainGenerator(config).generateChunk(0, 0);
    data.details = [
      { kind: "tree", x: 20, y: 0, z: 20, scale: 1, rotation: 0.5, tint: 0.5 },
      { kind: "rock", x: 30, y: 0, z: 20, scale: 1, rotation: 0.5, tint: 0.5 },
    ];
    const before = physics.colliderCount;
    terrain.add("0,0", data, 0, 0);
    expect(physics.colliderCount).toBe(before + 2);
    terrain.remove("0,0");
    expect(physics.colliderCount).toBe(before - 1);
  });
  it("resizes the crouching collider, keeps feet stable, and refuses standing under a ceiling", () => {
    run(90);
    const feet = player.position.y - player.height / 2;
    run(1, { ...idle, crouch: true });
    expect(player.crouching).toBe(true);
    expect(player.height).toBe(1.1);
    expect(player.position.y - player.height / 2).toBeCloseTo(feet, 2);
    const ceiling = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(1, 0.15, 1)
        .setTranslation(10, 1.5, 10)
        .setCollisionGroups(groups(Layers.obstacle)),
    );
    physics.world.step();
    run(10);
    expect(player.crouching).toBe(true);
    physics.world.removeCollider(ceiling, false);
    physics.world.step();
    run(10);
    expect(player.crouching).toBe(false);
    expect(player.height).toBe(1.8);
  });
  it("crosses a streamed chunk border without falling or teleporting", () => {
    player.teleport(127, 0.15, 64);
    run(90);
    run(180, { ...idle, x: 1 });
    expect(player.position.x).toBeGreaterThan(138);
    expect(player.grounded).toBe(true);
    expect(player.position.y).toBeCloseTo(0.925, 2);
  });
  it("stops at missing support and frees all terrain/obstacle colliders on removal", () => {
    terrain.remove("1,0");
    player.teleport(127, 0.15, 64);
    run(90);
    run(120, { ...idle, x: 1 });
    expect(player.position.x).toBeLessThan(127.4);
    expect(player.grounded).toBe(true);
    terrain.reset();
    expect(physics.colliderCount).toBe(1);
  });
  it("produces the same physical movement at 30 Hz and 120 Hz rendering", async () => {
    run(90);
    run(60, { ...idle, x: 1 }, 1 / 30);
    const slow = player.position.x;
    // Compare identical initial worlds, not a teleported character with cached contacts.
    const fastPhysics = await PhysicsWorld.create(),
      fastTerrain = new TerrainPhysicsManager(fastPhysics, config);
    const generator = new TerrainGenerator(config);
    for (let z = -1; z <= 1; z++)
      for (let x = -1; x <= 1; x++)
        fastTerrain.add(`${x},${z}`, generator.generateChunk(x, z), x, z);
    fastPhysics.world.step();
    const fastPlayer = new PlayerController(fastPhysics, fastTerrain);
    fastPlayer.teleport(10, 0.15, 10);
    const fast = () => ({ physics: fastPhysics, player: fastPlayer });
    simulate(fast, 90);
    simulate(fast, 240, { ...idle, x: 1 }, 1 / 120);
    expect(fastPlayer.position.x).toBeCloseTo(slow, 3);
    fastPlayer.dispose();
    fastTerrain.dispose();
    fastPhysics.dispose();
  });
  it("caps physics catch-up to five steps", () => {
    expect(physics.advance(10, () => {})).toBe(5);
    expect(physics.alpha).toBeLessThan(1);
  });
  it("initializes collider line geometry before its first visible render", () => {
    const scene = new Scene(),
      debug = new PhysicsDebugView(scene, physics);
    const lines = scene.children[0] as LineSegments;
    expect(lines.visible).toBe(false);
    debug.enabled = true;
    debug.update(1 / 240);
    expect(lines.visible).toBe(true);
    expect(lines.geometry.getAttribute("position").count).toBeGreaterThan(0);
    expect(lines.geometry.drawRange.count).toBeGreaterThan(0);
    debug.dispose();
    expect(scene.children).toHaveLength(0);
  });
  it("waits for terrain collision before enabling a spawned player", () => {
    terrain.reset();
    const generator = new TerrainGenerator(config);
    const spawn = new PlayerSpawnManager(physics, terrain, player);
    spawn.begin(generator);
    expect(spawn.trySpawn()).toBe(false);
    expect(player.enabled).toBe(false);
    terrain.add("0,0", generator.generateChunk(0, 0), 0, 0);
    physics.world.step();
    expect(spawn.trySpawn()).toBe(true);
    expect(player.enabled).toBe(true);
    expect(player.position.x).toBe(7);
    expect(player.position.z).toBe(7);
  });
  it("rejects a spawn capsule obstructed by a solid object", () => {
    const generator = new TerrainGenerator(config),
      spawn = new PlayerSpawnManager(physics, terrain, player);
    spawn.begin(generator);
    physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.5, 1, 0.5)
        .setTranslation(7, 1, 7)
        .setCollisionGroups(groups(Layers.obstacle)),
    );
    physics.world.step();
    expect(spawn.trySpawn()).toBe(false);
    expect(spawn.anchor.x !== 7 || spawn.anchor.z !== 7).toBe(true);
    physics.world.step();
    expect(spawn.trySpawn()).toBe(true);
  });
  it("suspends and restores the physical entity without changing position", () => {
    run(90);
    const start = player.position.clone();
    player.setEnabled(false);
    run(180, { ...idle, x: 1 });
    expect(player.position).toEqual(start);
    player.setEnabled(true);
    run(90);
    expect(player.position.distanceTo(start)).toBeLessThan(0.01);
  });
  it("uses exact non-flat render triangles for physics ray heights", () => {
    const generator = new TerrainGenerator({ ...config, amplitude: 1 });
    const data = generator.generateChunk(0, 0);
    terrain.add("0,0", data, 0, 0);
    physics.world.step();
    const n = config.resolution,
      ix = 3,
      iz = 4,
      a = (iz * (n + 1) + ix) * 3,
      b = a + 3,
      d = a + (n + 1) * 3;
    const height =
      data.positions[a + 1] * 0.5 +
      data.positions[b + 1] * 0.2 +
      data.positions[d + 1] * 0.3;
    const x = ((ix + 0.2) * 128) / n,
      z = ((iz + 0.3) * 128) / n;
    const hit = physics.ground(x, z, 500)!;
    expect(500 - hit.timeOfImpact).toBeCloseTo(height, 3);
  });
  it("limits interaction to three meters and lets an obstacle occlude a target", () => {
    const camera = new PerspectiveCamera();
    camera.position.set(10, 1.6, 10);
    camera.lookAt(10, 1.6, 0);
    const interaction = new InteractionSystem(physics, camera);
    const target = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.4, 1, 0.4)
        .setTranslation(10, 1, 7.5)
        .setCollisionGroups(groups(Layers.interactable)),
    );
    let interacted = false;
    interaction.targets.set(target.handle, {
      prompt: "test",
      interact: () => {
        interacted = true;
      },
    });
    physics.world.step();
    interaction.update(player.collider);
    expect(interaction.current?.prompt).toBe("test");
    interaction.interact();
    expect(interacted).toBe(true);
    const blocker = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.5, 1, 0.1)
        .setTranslation(10, 1, 8.5)
        .setCollisionGroups(groups(Layers.obstacle)),
    );
    physics.world.step();
    interaction.update(player.collider);
    expect(interaction.current).toBeNull();
    physics.world.removeCollider(blocker, false);
    camera.position.z = 12;
    interaction.update(player.collider);
    expect(interaction.current).toBeNull();
  });
});

describe("survival stats and deterministic spawn", () => {
  it("drains sprint stamina, enforces exhaustion, delays regeneration and charges jumping", () => {
    const stats = new PlayerStats();
    stats.step(1, true);
    expect(stats.stamina).toBe(82);
    stats.step(10, true);
    expect(stats.stamina).toBe(0);
    expect(stats.canSprint).toBe(false);
    expect(stats.jump()).toBe(false);
    stats.step(0.5, false);
    expect(stats.stamina).toBe(0);
    stats.step(0.4, false);
    expect(stats.stamina).toBeGreaterThan(0);
    stats.step(1, false);
    expect(stats.canSprint).toBe(true);
    const before = stats.stamina;
    expect(stats.jump()).toBe(true);
    expect(stats.stamina).toBe(before - 15);
  });
  it("selects repeatable dry gentle spawn candidates", () => {
    const generator = new TerrainGenerator(defaultConfig),
      a = findSpawnCandidates(generator, 5),
      b = findSpawnCandidates(generator, 5);
    expect(a).toEqual(b);
    expect(a).toHaveLength(5);
    for (const p of a) {
      expect(p.y).toBeGreaterThan(defaultConfig.seaLevel + 4);
      expect(generator.surface(p.x, p.z).slope).toBeLessThanOrEqual(0.42);
      expect(p).toBeInstanceOf(Vector3);
    }
  });
});
