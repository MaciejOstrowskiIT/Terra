/** Trusted synthetic load fixtures. Never included in the production image. */
import { serverConfig } from "../server/Config";
import { createGameServer } from "../server/Server";
import { MemoryDatabase, PostgresDatabase } from "../server/Database";
import { matchMaker } from "@colyseus/core";
import type { GameRoom } from "../server/GameRoom";
import { buildingRegistry } from "../src/building/BuildingRegistry";
const cfg = serverConfig(process.env);
const db = cfg.DATABASE_URL
  ? new PostgresDatabase(cfg.DATABASE_URL)
  : new MemoryDatabase();
if (db instanceof PostgresDatabase) await db.migrate();
const game = await createGameServer(cfg, db);
const room = matchMaker.getLocalRoomById(game.roomId) as GameRoom;
const fixture = room as unknown as {
  busy: boolean;
  acquire(): Promise<void>;
  publish(force: boolean): void;
};
const scenario = process.env.LOAD_SCENARIO || "clustered";
const placed = new Set<string>();
let working = false,
  baseCreated = false;
const timer = setInterval(() => {
  if (working || fixture.busy || room.faulted) return;
  working = true;
  void (async () => {
    await fixture.acquire();
    try {
      const sim = room.simulation;
      // Keep a long stationary synthetic sample from turning into dead clients.
      for (const p of sim.domain.players.values()) {
        p.survival.needsEnabled = false;
        p.survival.stats.health = 100;
      }
      if (scenario === "base" && !baseCreated && sim.players.size) {
        const pieces = [];
        for (let i = 0; i < 300; i++) {
          const x = sim.spawn.x + 12 + (i % 20) * 4,
            z = sim.spawn.z + Math.floor(i / 20) * 4,
            y = sim.generator.surface(x, z).height;
          pieces.push({
            id: `b1:${encodeURIComponent(cfg.WORLD_SEED)}:${i + 1}`,
            type: "foundation",
            position: [x, y, z],
            yaw: 0,
            health: buildingRegistry.get("foundation")!.health,
            grounded: true,
            supportIds: [],
            doorOpen: false,
            lit: false,
          });
        }
        sim.domain.buildings.restore({ nextId: 301, pieces }, cfg.WORLD_SEED);
        baseCreated = true;
      }
      if (scenario === "spread") {
        let index = 0,
          changed = false;
        for (const p of sim.players.values()) {
          const i = index++;
          if (placed.has(p.id)) continue;
          const x = sim.spawn.x + (i % 4) * 640,
            z = sim.spawn.z + Math.floor(i / 4) * 640;
          p.controller.teleport(
            x,
            sim.generator.surface(x, z).height + 0.12,
            z,
          );
          p.teleport++;
          placed.add(p.id);
          changed = true;
        }
        if (changed) {
          await sim.terrain.update(
            [...sim.players.values()].map((p) => p.controller.position),
          );
          sim.physics.world.step();
          fixture.publish(true);
        }
      }
    } finally {
      fixture.busy = false;
      working = false;
    }
  })().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}, 500);
process.on("SIGTERM", () => {
  clearInterval(timer);
  void game.stop();
});
console.info(
  `Synthetic ${scenario} fixture on :${cfg.PORT}; no fixture commands are exposed over the network.`,
);
