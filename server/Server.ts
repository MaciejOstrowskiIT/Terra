import { createServer } from "node:http";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { Server, matchMaker } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { contentManifest, contentParts } from "../src/network/ContentManifest";
import { prepareMods, installMods } from "../src/mods/ModLoader";
import { modSession } from "../src/mods/ModSession";
import { GameRoom } from "./GameRoom";
import { loadServerMods } from "./ServerMods";
import type { ServerConfig } from "./Config";
import { secretMatches, type Database } from "./Database";
export async function createGameServer(
  config: ServerConfig,
  database: Database,
) {
  await database.lockWorld?.(config.WORLD_ID);
  // The same startup registries and validated JSON packs as the matching client.
  installMods(prepareMods(await loadServerMods(config.MODS_DIRECTORY)));
  const content = await contentManifest();
  const worldContent = await contentManifest(true);
  const parts = await contentParts();
  const http = createServer();
  const transport = new WebSocketTransport({
    server: http,
    maxPayload: 8192,
    pingInterval: 10000,
    pingMaxRetries: 3,
    beforeUpgrade: (_url, context) => {
      const origin = context.headers.get("origin");
      if (origin && !config.origins.includes(String(origin)))
        return new Response("Forbidden", { status: 403 });
    },
  });
  const app = transport.getExpressApp();
  let roomId = "",
    ready = false;
  const limits = new Map<string, { time: number; requests: number }>();
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !config.origins.includes(origin)) {
      res.status(403).end();
      return;
    }
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    if (
      req.url.startsWith("/matchmake/") &&
      !/^\/matchmake\/(joinById|reconnect)\//.test(req.url)
    ) {
      res.status(403).json({ error: "Use the existing world session" });
      return;
    }
    next();
  });
  app.get("/healthz", (_req, res) => {
    const healthy =
      ready &&
      !(matchMaker.getLocalRoomById(roomId) as GameRoom | undefined)?.faulted;
    res.status(healthy ? 200 : 503).json({ ok: healthy });
  });
  app.get("/session", (_req, res) =>
    res
      .status(ready ? 200 : 503)
      .json({ roomId, content, parts, mods: modSession.profile() }),
  );
  app.post("/guest", async (_req, res) => {
    try {
      res.json(await database.guest());
    } catch {
      res.status(503).json({ error: "Identity storage unavailable" });
    }
  });
  const delay = monitorEventLoopDelay({ resolution: 20 });
  delay.enable();
  app.post("/admin/metrics/reset", (req, res) => {
    if (
      !config.ADMIN_TOKEN ||
      !secretMatches(
        req.headers.authorization ?? "",
        `Bearer ${config.ADMIN_TOKEN}`,
      )
    ) {
      res.status(401).end();
      return;
    }
    const room = matchMaker.getLocalRoomById(roomId) as GameRoom | undefined;
    room?.profiler.samples.clear();
    delay.reset();
    res.json({ ok: true });
  });
  app.get("/admin/metrics", (req, res) => {
    if (
      !config.ADMIN_TOKEN ||
      !secretMatches(
        req.headers.authorization ?? "",
        `Bearer ${config.ADMIN_TOKEN}`,
      )
    ) {
      res.status(401).end();
      return;
    }
    const room = matchMaker.getLocalRoomById(roomId) as GameRoom | undefined;
    res.json({
      ...room?.operatorMetrics(),
      players: room?.simulation.players.size,
      chunks: room?.simulation.terrain.chunks.size,
      memory: process.memoryUsage(),
      databaseMs: database.queryMs ?? null,
      progression: room
        ? [...room.simulation.domain.players].map(([id, p]) => ({
            id,
            level: p.progression.level,
            points: p.progression.points,
            ...p.progression.metrics,
            recentXP: p.progression.events,
          }))
        : [],
      eventLoopDelayMs: delay.mean / 1e6,
      eventLoopDelayP95Ms: delay.percentile(95) / 1e6,
      cpuMicroseconds: process.cpuUsage(),
    });
  });
  const server = new Server({
    transport,
    gracefullyShutdown: false,
    greet: false,
  });
  matchMaker.controller.exposedMethods = ["joinById", "reconnect"];
  matchMaker.controller.getCorsHeaders = (headers) => ({
    "Access-Control-Allow-Origin": config.origins.includes(
      headers.get("origin") ?? "",
    )
      ? headers.get("origin")!
      : "null",
    Vary: "Origin",
  });
  server.define("survival", GameRoom, {
    config,
    database,
    content,
    worldContent,
  });
  await server.listen(config.PORT, "0.0.0.0");
  // Guard before Colyseus's own router, which otherwise precedes Express.
  const listeners = http.listeners("request");
  http.removeAllListeners("request");
  http.on("request", (req, res) => {
    if (req.headers.origin && !config.origins.includes(req.headers.origin)) {
      res.writeHead(403).end();
      return;
    }
    if (req.url !== "/healthz") {
      // Before BOTH Express and Colyseus routes. Trust only the immediate peer.
      const ip = req.socket.remoteAddress ?? "unknown",
        now = Date.now();
      if (limits.size >= 2048)
        for (const [key, v] of limits)
          if (now - v.time > 60000) limits.delete(key);
      let limit = limits.get(ip);
      if (!limit) {
        if (limits.size >= 2048) {
          res.writeHead(429).end();
          return;
        }
        limit = { time: now, requests: 0 };
        limits.set(ip, limit);
      }
      if (now - limit.time > 60000) {
        limit.time = now;
        limit.requests = 0;
      }
      if (++limit.requests > 60) {
        res.writeHead(429).end();
        return;
      }
    }
    if (Number(req.headers["content-length"] ?? 0) > 8192) {
      res.writeHead(413).end();
      return;
    }
    if (
      req.url?.startsWith("/matchmake/") &&
      !/^\/matchmake\/(joinById|reconnect)\//.test(req.url)
    ) {
      res.writeHead(403).end();
      return;
    }
    let bytes = 0;
    req.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > 8192) req.destroy();
    });
    for (const listener of listeners) listener.call(http, req, res);
  });
  try {
    const room = await matchMaker.createRoom("survival", {});
    roomId = room.roomId;
    ready = true;
  } catch (e) {
    await server.gracefullyShutdown(false);
    delay.disable();
    throw e;
  }
  return {
    server,
    roomId,
    content,
    async stop() {
      ready = false;
      await server.gracefullyShutdown(false);
      delay.disable();
      await database.close();
    },
  };
}
