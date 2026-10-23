import { PhysicsWorld } from "../src/physics/PhysicsWorld";
import { TerrainPhysicsManager } from "../src/physics/TerrainPhysicsManager";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { PlayerController } from "../src/player/PlayerController";
import { defaultConfig, type ChunkData } from "../src/world/types";

const staged = process.argv.includes("--staged");
const config = {
  ...defaultConfig,
  seed: "alpine-asasd",
  adaptiveQuality: false,
};
const generator = new TerrainGenerator(config);
const chunks: { x: number; z: number; data: ChunkData }[] = [];
for (let z = -1; z <= 1; z++)
  for (let x = -1; x <= 3; x++)
    chunks.push({ x, z, data: generator.generateChunk(x, z) });
const rounds = [];
for (let round = 0; round < 6; round++) {
  const physics = await PhysicsWorld.create();
  const manager = new TerrainPhysicsManager(
    physics,
    config,
    () => false,
    staged ? { activationBudgetMs: 1 } : undefined,
  );
  const addMs: number[] = [],
    updateMs: number[] = [];
  for (const chunk of chunks) {
    const start = performance.now();
    manager.add(`${chunk.x},${chunk.z}`, chunk.data, chunk.x, chunk.z);
    addMs.push(performance.now() - start);
  }
  const flush = (x: number) => {
    let iterations = 0;
    do {
      const start = performance.now();
      manager.update({ x, z: 64 });
      updateMs.push(performance.now() - start);
      if (++iterations > 2000) throw Error("Collision work did not settle");
    } while (staged && manager.diagnostics.queued > 0);
  };
  flush(64);
  const initialColliders = physics.colliderCount;
  flush(192);
  flush(320);
  const stepStart = performance.now();
  physics.world.step();
  const stepMs = performance.now() - stepStart;
  if (!manager.hasSupport(320, 64))
    throw Error("Missing final terrain support");
  const player = new PlayerController(physics, manager);
  player.teleport(320, generator.height(320, 64) + 2, 64);
  const idle = { x: 0, z: 0, jump: false, crouch: false, sprint: false };
  const steady: number[] = [];
  for (let i = 0; i < 180; i++) {
    const start = performance.now();
    physics.advance(
      1 / 60,
      (dt) => player.step(dt, idle, 0),
      () => player.afterStep(),
    );
    if (i >= 60) steady.push(performance.now() - start);
  }
  const finalPlayerY = player.position.y;
  player.dispose();
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  if (round)
    rounds.push({
      maxAddMs: Math.max(...addMs),
      maxUpdateMs: Math.max(...updateMs),
      totalAddMs: sum(addMs),
      totalUpdateMs: sum(updateMs),
      updates: updateMs.length,
      initialColliders,
      finalColliders: physics.colliderCount,
      stepMs,
      steadyPhysicsMeanMs: sum(steady) / steady.length,
      finalPlayerY,
    });
  manager.dispose();
  if (physics.colliderCount !== 0) throw Error("Collider leak");
  physics.dispose();
}
console.log(
  JSON.stringify(
    {
      note: "Actual Rapier creation/removal, 15 generated chunks, initial 3x3 then two chunk crossings. CPU microbenchmark, not gameplay FPS. Generation excluded. First round discarded.",
      staged,
      seed: config.seed,
      resolution: config.resolution,
      details: chunks.reduce((n, c) => n + c.data.details.length, 0),
      rounds,
    },
    null,
    2,
  ),
);
