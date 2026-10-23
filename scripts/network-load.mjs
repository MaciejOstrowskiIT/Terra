import { Client } from "@colyseus/sdk";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [key, ...value] = a.replace(/^--/, "").split("=");
    return [key, value.join("=") || "1"];
  }),
);
const url = args.url || "http://127.0.0.1:2573";
const seconds = Math.max(5, Math.min(600, Number(args.seconds || 20)));
const counts = (args.counts || "2,4,8").split(",").map(Number);
if (counts.some((n) => !Number.isInteger(n) || n < 1 || n > 16))
  throw Error("Invalid client count");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const percentile = (values, p) => {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  return sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)]
    : null;
};
const stats = (values) => ({
  count: values.length,
  p50: percentile(values, 0.5),
  p95: percentile(values, 0.95),
  p99: percentile(values, 0.99),
});
const clients = [],
  results = [];
let decodeErrors = 0;
for (const method of ["warn", "error"]) {
  const original = console[method].bind(console);
  console[method] = (...values) => {
    if (
      /refId.*not found|definition mismatch|field not defined/.test(
        String(values[0]),
      )
    )
      decodeErrors++;
    original(...values);
  };
}
let child,
  info,
  active = false;
const admin = args["admin-file"]
  ? (await readFile(args["admin-file"], "utf8")).trim()
  : randomBytes(32).toString("hex");
try {
  if (args.spawn) {
    child = spawn(
      process.execPath,
      [args.spawn === "1" ? "dist-server/index.mjs" : args.spawn],
      {
        env: {
          ...process.env,
          NODE_ENV: "development",
          ALLOW_EPHEMERAL: "1",
          PORT: new URL(url).port,
          WORLD_ID: args.world || "stage21-load",
          WORLD_SEED: "ggagag",
          MAX_PLAYERS: String(Math.max(...counts)),
          ADMIN_TOKEN: admin,
          LOAD_SCENARIO: args.scenario || "clustered",
        },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    child.stderr.on("data", (b) => process.stderr.write(b));
    child.stdout.on("data", (b) => process.stderr.write(b));
  }
  for (let i = 0; i < 150; i++) {
    try {
      const r = await fetch(`${url}/session`);
      if (r.ok) {
        info = await r.json();
        break;
      }
    } catch {}
    if (child?.exitCode !== null && child?.exitCode !== undefined)
      throw Error("Server exited");
    await sleep(200);
  }
  if (!info) throw Error("Server did not become ready");
  for (const count of counts) {
    while (clients.length < count) {
      const { token } = await (
        await fetch(`${url}/guest`, { method: "POST" })
      ).json();
      const room = await new Client(url).joinById(info.roomId, {
        protocol: Number(args.protocol || 2),
        revision: "terra-stage20-1",
        content: info.content,
        token,
        name: `Load ${clients.length + 1}`,
      });
      const entry = {
        room,
        seq: 0,
        ack: 0,
        inputTimer: undefined,
        bytes: 0,
        out: 0,
        patch: [],
        rtt: [],
        ticks: [],
        messages: 0,
        lastSelf: undefined,
      };
      clients.push(entry);
      const receive = room.connection.events.onmessage;
      room.connection.events.onmessage = (event) => {
        if (active) {
          entry.bytes += event.data.byteLength;
          entry.messages++;
          if (new Uint8Array(event.data)[0] === 15)
            entry.patch.push(event.data.byteLength);
        }
        receive(event);
      };
      const send = room.connection.send.bind(room.connection);
      room.connection.send = (data) => {
        if (active) entry.out += data.byteLength;
        send(data);
      };
      room.onMessage("*", () => {});
      room.onMessage("self", (s) => {
        entry.lastSelf = s;
        entry.ack = s.seq;
        entry.seq = Math.max(entry.seq, s.seq);
      });
      room.onMessage("pong", (t) => {
        if (active) entry.rtt.push(performance.now() - t);
      });
      room.onMessage("serverMetrics", (m) => {
        if (active && Number.isFinite(m.tickMs)) entry.ticks.push(m.tickMs);
      });
      entry.inputTimer = setInterval(() => {
        if (entry.seq - entry.ack > 90) return;
        room.send("input", {
          seq: ++entry.seq,
          x: args.scenario === "moving" ? 1 : 0,
          z: 0,
          yaw: 0,
          pitch: 0,
          jump: false,
          sprint: args.scenario === "moving",
          crouch: false,
          ascend: false,
          dive: false,
          reel: false,
        });
      }, 1000 / 30);
    }
    await sleep(Number(args.warmup || 3) * 1000);
    for (const c of clients)
      Object.assign(c, {
        bytes: 0,
        out: 0,
        patch: [],
        rtt: [],
        ticks: [],
        messages: 0,
      });
    await fetch(`${url}/admin/metrics/reset`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin}` },
    }).catch(() => {});
    const before = await fetch(`${url}/admin/metrics`, {
      headers: { Authorization: `Bearer ${admin}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    const started = performance.now();
    active = true;
    const ping = setInterval(() => {
      for (const c of clients) c.room.send("ping", performance.now());
    }, 1000);
    const memorySamples = [];
    const sampleTimer = setInterval(() => {
      void fetch(`${url}/admin/metrics`, {
        headers: { Authorization: `Bearer ${admin}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((m) => {
          if (m)
            memorySamples.push({
              seconds: (performance.now() - started) / 1000,
              rss: m.memory?.rss,
              heap: m.memory?.heapUsed,
              queuedBytes: Math.max(
                0,
                ...(m.clients ?? []).map((c) => c.queued ?? 0),
              ),
              tick: m.tick,
            });
        })
        .catch(() => {});
    }, 5000);
    await sleep(seconds * 1000);
    clearInterval(ping);
    clearInterval(sampleTimer);
    active = false;
    const duration = (performance.now() - started) / 1000;
    const after = await fetch(`${url}/admin/metrics`, {
      headers: { Authorization: `Bearer ${admin}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    const cpu =
      before?.cpuMicroseconds && after?.cpuMicroseconds
        ? ((after.cpuMicroseconds.user -
            before.cpuMicroseconds.user +
            (after.cpuMicroseconds.system - before.cpuMicroseconds.system)) /
            1e6 /
            duration) *
          100
        : null;
    const result = {
      players: count,
      scenario: args.scenario || "clustered stationary inputs",
      seconds: duration,
      serverCpuOneCorePercent: cpu,
      memorySamples,
      observedSimulationHz:
        Number.isFinite(after?.tick) && Number.isFinite(before?.tick)
          ? (after.tick - before.tick) / duration
          : null,
      perClient: clients.map((c) => ({
        incomingBytesPerSecond: c.bytes / duration,
        outgoingBytesPerSecond: c.out / duration,
        messagesPerSecond: c.messages / duration,
        schemaPatchBytes: stats(c.patch),
        rttMs: stats(c.rtt),
        receivedTickSamplesMs: stats(c.ticks),
        inputBacklog: c.seq - c.ack,
      })),
      serverBefore: before,
      serverAfter: after,
    };
    results.push(result);
    console.log(
      JSON.stringify({
        players: count,
        scenario: result.scenario,
        receiveBps: result.perClient[0].incomingBytesPerSecond,
        rtt: result.perClient[0].rttMs,
        tick: after?.distributions?.tickMs,
        cpuOneCorePercent: cpu,
        memoryRss: after?.memory?.rss,
      }),
    );
  }
} finally {
  active = false;
  for (const c of clients) {
    clearInterval(c.inputTimer);
    await c.room.leave().catch(() => {});
  }
  if (child) {
    child.kill("SIGTERM");
    await sleep(500);
  }
  const output = resolve(args.output || ".docker-local/stage21-load.json");
  await mkdir(dirname(output), { recursive: true });
  await writeFile(
    output,
    JSON.stringify(
      {
        created: new Date().toISOString(),
        node: process.version,
        platform: process.platform,
        url,
        protocol: Number(args.protocol || 2),
        storage: process.env.DATABASE_URL
          ? "PostgreSQL"
          : "external or ephemeral",
        results,
        decodeErrors,
      },
      null,
      2,
    ),
  );
  console.log(`Report: ${output}`);
  if (decodeErrors) process.exitCode = 1;
}
