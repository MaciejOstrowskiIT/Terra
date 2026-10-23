# Stage 21 — measured network results

Measured on 2026-10-21, win32, Node v24.14.0, AMD Ryzen 9 9900X 12-Core Processor             (24 logical CPUs). Local headless clients; PostgreSQL 17 in Docker. CPU below is the game-server process as percent of one CPU core. The machine also hosted development tools.

## Stationary baseline comparison

Same-storage ephemeral baseline and initial optimization samples: 12 seconds per cohort, first client, no GPU rendering. This comparison excludes initial join payloads. It is separate from the final PostgreSQL table.

| Players | Before B/s | After B/s | Reduction |
| --- | ---: | ---: | ---: |
| 2 | 12903 | 6931 | 46.3% |
| 4 | 12245 | 7601 | 37.9% |
| 8 | 14216 | 9556 | 32.8% |

## Final eight-client PostgreSQL samples

Each scenario: 5-second warmup then 40 seconds, fresh profiling window. Mean traffic is per client; RTT and schema patch p95 use the first client. Spread places clients 640 m apart. Base adds 300 synthetic foundations. Moving sends normal sprinting input through the same authoritative controller, exercising chunk/AOI changes. Synthetic fixtures keep clients alive and do not expose grants/teleports to gameplay clients.

| Scenario | Tick p50 / p95 / p99 ms | Sim Hz | Receive / send KiB/s | RTT p95 ms | Patch p95 B | CPU % one core |
| --- | --- | ---: | --- | ---: | ---: | ---: |
| clustered | 1.11 / 1.55 / 1.81 | 29.99 | 9.0 / 1.7 | 2.39 | 352 | 6.8 |
| spread | 1.94 / 3.91 / 4.68 | 30.03 | 5.5 / 1.7 | 5.59 | 79 | 11.8 |
| base | 1.31 / 1.91 / 2.17 | 30.00 | 9.0 / 1.7 | 3.49 | 352 | 7.8 |
| moving | 1.18 / 1.70 / 2.01 | 30.00 | 13.6 / 1.7 | 2.51 | 509 | 8.8 |

| Scenario | Schema encode/enqueue p95 ms | Storage p95 ms | RSS start → end MiB | Tick overruns / dropped steps | Decode errors | Queue sampled max B |
| --- | ---: | ---: | --- | --- | ---: | ---: |
| clustered | 0.23 | 17.48 | 209.3 → 201.7 | 0 / 0 | 0 | 0 |
| spread | 0.22 | 30.89 | 478.2 → 367.3 | 0 / 0 | 0 | 0 |
| base | 0.23 | 25.83 | 211.4 → 203.6 | 0 / 0 | 0 | 0 |
| moving | 0.32 | 15.38 | 208.1 → 222.6 | 0 / 0 | 0 | 0 |

No final sample reported sustained tick overruns or schema decode failures. Short RSS/heap observations cannot prove absence of a leak; repeat longer routes/soaks and compare post-GC behavior before drawing that conclusion. Initial cold Rapier/startup samples are excluded by warmup/reset. Loopback RTT is specific to this local setup.

Two-/four-/eight-client cohorts were also exercised while developing clustered, spread, base and moving scenarios. A moving run exposed an AOI bootstrap bug; its results were rejected, the view transition was corrected, and all four final eight-client samples above were rerun with a harness that fails on schema decoding errors.

## Validation and limits

- Completed validation: full suite 433 passed / 3 skipped; isolated PostgreSQL integration 35 passed; strict frontend/server TypeScript and production builds passed. The final client action-sequence recovery adjustment was included in the local Docker frontend refresh; tests were not repeated after that adjustment at the user's request.
- Isolated PostgreSQL integration covers authentication/replay rejection, concurrent harvesting/container transfer/building, region snapshots/deltas, AOI exit/re-entry, transport reconnect, process restart and failed-commit recovery. Real server melee hitboxes are checked with and without an obstructing wall.
- The harness has no browser physics prediction/rendering loop, so reconciliation frequency and client GPU/frame-time are not invented here. Use **F8 → Network** and browser performance tools for those measurements.
- No 16-client or multi-hour soak certification; current cap is eight. Network settings do not turn the inherited surface-only multiplayer mode into caves/dungeons or add a server mod loader.

Machine-readable observations, sample counts and memory checkpoints: [JSON report](stage21-network-measurements.json). Reproduction/configuration and remaining scope: [Stage 21](stage-21-networking.md).
