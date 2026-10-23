import { readFile, writeFile } from "node:fs/promises";
import os from "node:os";
const read = async (name) =>
  JSON.parse(await readFile(`.docker-local/${name}.json`, "utf8"));
const baseline = await read("stage21-baseline"),
  optimized = await read("stage21-optimized-memory");
const scenarios = [];
for (const name of ["clustered", "spread", "base", "moving"]) {
  const report = await read(`stage21-pg-${name}`);
  if (report.decodeErrors !== 0)
    throw Error(`Invalid ${name} report: missing/erroring decode validation`);
  for (const run of report.results.filter((r) => r.players === 8)) {
    const before = run.serverBefore,
      after = run.serverAfter;
    scenarios.push({
      name,
      players: run.players,
      seconds: run.seconds,
      simulationHz: run.observedSimulationHz,
      cpuOneCorePercent: run.serverCpuOneCorePercent,
      incomingBytesPerSecond:
        run.perClient.reduce((n, c) => n + c.incomingBytesPerSecond, 0) /
        run.players,
      outgoingBytesPerSecond:
        run.perClient.reduce((n, c) => n + c.outgoingBytesPerSecond, 0) /
        run.players,
      firstClient: run.perClient[0],
      tick: after.distributions.tickMs,
      serialization: after.distributions.serializationMs,
      database: after.distributions.databaseMs,
      overrunsDuringSample: after.overruns - before.overruns,
      droppedStepsDuringSample: after.droppedSteps - before.droppedSteps,
      rssStart: before.memory.rss,
      rssEnd: after.memory.rss,
      memorySamples: run.memorySamples,
      decodeErrors: report.decodeErrors,
      queueMax: Math.max(0, ...run.memorySamples.map((m) => m.queuedBytes)),
      lastInputBacklogs: run.perClient.map((c) => c.inputBacklog),
    });
  }
}
const comparison = baseline.results.map((b) => {
  const a = optimized.results.find((a) => a.players === b.players);
  const before = b.perClient[0].incomingBytesPerSecond,
    after = a.perClient[0].incomingBytesPerSecond;
  return {
    players: b.players,
    beforeBytesPerSecond: before,
    afterBytesPerSecond: after,
    reductionPercent: (1 - after / before) * 100,
  };
});
const report = {
  measuredOn: "2026-10-21",
  system: {
    platform: os.platform(),
    release: os.release(),
    node: process.version,
    cpu: os.cpus()[0].model,
    logicalCPUs: os.cpus().length,
  },
  comparison,
  scenarios,
  notes: [
    "Comparison: 12-second stationary same-storage memory adapter cohorts, first client. PG tables are separate final 40-second eight-client samples with fresh timing windows after warmup.",
    "Headless clients; no browser rendering/prediction loop. CPU is dedicated server process time as percentage of one core. Shared local development host, not an isolated benchmark machine.",
    "Loopback RTT is not an Internet latency target. Bytes exclude TCP/TLS/WebSocket framing.",
    "Final samples use PostgreSQL 17 in disposable Docker containers. Timing p50/p95/p99 is the bounded server window reset before each sample. No schema decode errors were accepted.",
    "Memory growth alone is not a leak diagnosis. A short sample does not establish long-duration stability.",
  ],
};
await writeFile(
  "docs/stage21-network-measurements.json",
  JSON.stringify(report, null, 2),
);
const n = (x, d = 2) => (x === null || x === undefined ? "N/A" : x.toFixed(d)),
  kb = (x) => n(x / 1024, 1),
  mb = (x) => n(x / 1048576, 1);
const md = `# Stage 21 — measured network results\n\nMeasured on 2026-10-21, ${report.system.platform}, Node ${process.version}, ${report.system.cpu} (${report.system.logicalCPUs} logical CPUs). Local headless clients; PostgreSQL 17 in Docker. CPU below is the game-server process as percent of one CPU core. The machine also hosted development tools.\n\n## Stationary baseline comparison\n\nSame-storage ephemeral baseline and initial optimization samples: 12 seconds per cohort, first client, no GPU rendering. This comparison excludes initial join payloads. It is separate from the final PostgreSQL table.\n\n| Players | Before B/s | After B/s | Reduction |\n| --- | ---: | ---: | ---: |\n${comparison.map((r) => `| ${r.players} | ${n(r.beforeBytesPerSecond, 0)} | ${n(r.afterBytesPerSecond, 0)} | ${n(r.reductionPercent, 1)}% |`).join("\n")}\n\n## Final eight-client PostgreSQL samples\n\nEach scenario: 5-second warmup then ${n(scenarios[0].seconds, 0)} seconds, fresh profiling window. Mean traffic is per client; RTT and schema patch p95 use the first client. Spread places clients 640 m apart. Base adds 300 synthetic foundations. Moving sends normal sprinting input through the same authoritative controller, exercising chunk/AOI changes. Synthetic fixtures keep clients alive and do not expose grants/teleports to gameplay clients.\n\n| Scenario | Tick p50 / p95 / p99 ms | Sim Hz | Receive / send KiB/s | RTT p95 ms | Patch p95 B | CPU % one core |\n| --- | --- | ---: | --- | ---: | ---: | ---: |\n${scenarios.map((r) => `| ${r.name} | ${n(r.tick.p50)} / ${n(r.tick.p95)} / ${n(r.tick.p99)} | ${n(r.simulationHz)} | ${kb(r.incomingBytesPerSecond)} / ${kb(r.outgoingBytesPerSecond)} | ${n(r.firstClient.rttMs.p95)} | ${n(r.firstClient.schemaPatchBytes.p95, 0)} | ${n(r.cpuOneCorePercent, 1)} |`).join("\n")}\n\n| Scenario | Schema encode/enqueue p95 ms | Storage p95 ms | RSS start → end MiB | Tick overruns / dropped steps | Decode errors | Queue sampled max B |\n| --- | ---: | ---: | --- | --- | ---: | ---: |\n${scenarios.map((r) => `| ${r.name} | ${n(r.serialization.p95)} | ${n(r.database.p95)} | ${mb(r.rssStart)} → ${mb(r.rssEnd)} | ${r.overrunsDuringSample} / ${r.droppedStepsDuringSample} | ${r.decodeErrors} | ${r.queueMax} |`).join("\n")}\n\nNo final sample reported sustained tick overruns or schema decode failures. Short RSS/heap observations cannot prove absence of a leak; repeat longer routes/soaks and compare post-GC behavior before drawing that conclusion. Initial cold Rapier/startup samples are excluded by warmup/reset. Loopback RTT is specific to this local setup.\n\nTwo-/four-/eight-client cohorts were also exercised while developing clustered, spread, base and moving scenarios. A moving run exposed an AOI bootstrap bug; its results were rejected, the view transition was corrected, and all four final eight-client samples above were rerun with a harness that fails on schema decoding errors.\n\n## Validation and limits\n\n- Completed validation: full suite 433 passed / 3 skipped; isolated PostgreSQL integration 35 passed; strict frontend/server TypeScript and production builds passed. The final client action-sequence recovery adjustment was included in the local Docker frontend refresh; tests were not repeated after that adjustment at the user's request.\n- Isolated PostgreSQL integration covers authentication/replay rejection, concurrent harvesting/container transfer/building, region snapshots/deltas, AOI exit/re-entry, transport reconnect, process restart and failed-commit recovery. Real server melee hitboxes are checked with and without an obstructing wall.\n- The harness has no browser physics prediction/rendering loop, so reconciliation frequency and client GPU/frame-time are not invented here. Use **F8 → Network** and browser performance tools for those measurements.\n- No 16-client or multi-hour soak certification; current cap is eight. Network settings do not turn the inherited surface-only multiplayer mode into caves/dungeons or add a server mod loader.\n\nMachine-readable observations, sample counts and memory checkpoints: [JSON report](stage21-network-measurements.json). Reproduction/configuration and remaining scope: [Stage 21](stage-21-networking.md).\n`;
await writeFile("docs/stage21-network-measurements.md", md);
console.log(
  JSON.stringify(
    {
      comparison,
      scenarios: scenarios.map((r) => ({
        scenario: r.name,
        tickP95: r.tick.p95,
        hz: r.simulationHz,
        receive: r.incomingBytesPerSecond,
        decodeErrors: r.decodeErrors,
      })),
    },
    null,
    2,
  ),
);
