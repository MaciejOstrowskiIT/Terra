# Stage 21 — synchronization and interest management

The existing Colyseus authority, Rapier controller, gameplay services and PostgreSQL saves remain in place. Network protocol **2** requires matching frontend/server builds. The gameplay catalog revision stays `terra-stage20-1`: changing networking does not invalidate world seed/configuration or content fingerprints. Database schema 1 accepts optional receipt/cooldown fields; older player snapshots still load. Single-player IndexedDB is unchanged.

## Audit and architecture

| Stage 20 finding | Stage 21 change |
| --- | --- |
| Full nearby JSON every second/after actions | Region snapshots on subscription, versioned deltas afterwards |
| Per-player scans over every entity, 384/448 m player radius | Server spatial grid, 160/192 m dynamic AOI, separate static/resource regions |
| Separate schema encoding for identical visibility | Shared public views **after** a per-client bootstrap/transition patch |
| Metrics sent at movement frequency | Measured bytes/categories and server metrics at 1 Hz |
| Rollback on every acknowledgement | Agreed predictions within 2.5 cm and matching movement modes skip replay |
| Arrival-time interpolation, hard-coded delay | Server-tick timeline, configurable delay and explicit teleport markers |
| Duplicate operations lacked recoverable results | 64 durable receipts per character; same key/content returns its committed result |
| One SQL upsert/roundtrip for every saved player | Batch changed records, skip unchanged offline profiles |
| Reconnect mainly restored position | AOI/read-model resync, safe command retry, immediate reconnect eligibility |
| Visibility could retain a recreated schema instance | Instance-aware keys and safe transition before joining a drained shared view |

Authority already covered surface movement, harvesting, inventory, crafting/stations, buildings, storage, survival/death, wildlife, PvE and fishing. Clients own presentation and movement prediction. Pristine resources/terrain regenerate from the authoritative world configuration and stable IDs. Renderer and gameplay services are reused.

The audit confirms inherited gaps: multiplayer uses `caveVersion: 0`; server cave/dungeon/POI interaction is not implemented. Advanced PvP/parry/dodge replication, sleeping-bag binding and loading custom server mod packs remain incomplete. These single-player features are not presented as completed multiplayer systems.

Main files: `server/GameRoom.ts`, `InterestGrid.ts`, `SharedViews.ts`, `RegionReplication.ts`, `ServerProfiler.ts`, `Database.ts`, `Simulation.ts` and `ServerWildlife.ts`; client `src/network/MultiplayerSession.ts`, `ClientPrediction.ts`, `Interpolation.ts`, `WorldReplication.ts`, `RemotePlayers.ts`, `RemoteWildlife.ts`, `MultiplayerGame.ts` and `NetworkDiagnostics.ts`. Compose/env examples, README, the existing DevTools Network tab, two Stage 21 test files and reproducible validation/load/report scripts were updated as well.

## Configuration and budgets

| Env setting | Default | Purpose |
| --- | ---: | --- |
| `TICK_RATE` | 30 Hz | Fixed input/simulation steps, two Rapier substeps |
| `PATCH_RATE` | 15 Hz | Independent Colyseus schema patch rate |
| `AOI_RADIUS` | 160 m | Dynamic actor enter distance |
| `AOI_HYSTERESIS` | 32 m | Additional leave distance |
| `INTERACTION_RADIUS` | 80 m | High-priority nearby AI/context band; actual actions still require server-validated reach, typically 3–6 m |
| `LANDMARK_RADIUS` | 384 m | Public static building regions |
| `INTERPOLATION_MS` | 120 ms | Remote transform delay |

Compose forwards these settings; deployment env examples include them. Static subscriptions intersect chunk bounds and use hysteresis. Resource mutations extend eight chunks around players to cover the procedural render horizon, preserving destroyed trees beyond actor AOI.

Installed Colyseus `setFixedTimestep` owns accumulation and bounds catch-up at five steps. An eight-step room backlog retains short durable-write pauses, with at most four pending simulation steps per callback. Inputs are sequence-checked, queued at most 12 per player, consumed once per tick. Prediction history is capped at 120 inputs. Command queues are bounded at 32 globally/eight per client; token buckets separately limit input, commands, ping and resync. Incoming WebSocket payload limit: 8 KiB.

Region journals retain 32 updates; older subscribers get current snapshots. Interpolation retains 32 samples/entity, profiling retains 2,048 samples/category, development scheduling retains 256 messages/direction and player receipts retain 64 results. Slow/oversized outgoing connections close before a frame would exceed the 512 KiB queue budget. A huge individual region snapshot still needs future paging; state is never silently truncated.

## Regional replication and privacy

`WorldDelta` carries room epoch, reset flag, region removals and revisions. Snapshots replace a region; deltas require the stated base revision. Stale updates are ignored and gaps request rate-limited resync. Subscriptions prioritize proximity. Unsubscribing removes client read models, not simulation entities or persistent mutations.

Public regions contain building transforms/health/doors/lights and resource mutations. Inventory, crafting reservations, survival, containers and station contents stay private, with shared-container/station details restricted to interaction proximity. Region geometry and individual weather particles are not transmitted.

Players/projectiles and nearby combat animals use high priority. Distant noncombat animals are simulated at approximately 5 Hz and replicated up to approximately 6 Hz. Unchanged AI transforms are not dirtied just to advance a timestamp. Animal catalogs send only on membership/death/generation changes. Context/static data checks run at lower frequency and after durable changes. Cosmetic event IDs prevent repeated effects independently of persistent state.

## Movement and recovery

Prediction uses the existing walking/sprinting/jumping/crouching/swimming/climbing controller at the authoritative rate. Reconciliation restores position, velocities, modes and stats before replaying pending input. Camera correction is separate from the physical capsule, capped at 0.5 m and suppressed for large/obstructed corrections. Respawns increment teleport markers.

Remote players/wildlife interpolate server ticks, wrap orientation over the shortest arc, extrapolate at most 80 ms/12 m/s and hold stationary/dead poses. Discontinuities clear buffers instead of blending through walls. Local attack animations start immediately; existing server hitboxes and collision determine damage. Retries cannot apply another attack/reward. Historical rewind/lag compensation is not enabled: PvE collisions use current authoritative geometry.

Commands serialize across clients and batch up to eight queued operations per commit. Receipts and effects persist together. Success is sent only after commit. Identical retries return saved results; conflicting/expired keys fail. PostgreSQL errors fail the room closed and prevent publication/saving of an uncertain draft. Tests cover partial SQL rollback and an injected failed room commit, followed by recovery from the last durable state.

Transport reconnect uses supported Colyseus lifecycle with a 20-second reservation and SDK minimum uptime zero. Movement/delayed-message queues clear, authoritative read models resynchronize, pending commands retry with original keys. Malformed traffic does not receive a reservation. After a restart/expired reservation, **Rejoin saved character** reloads the join screen; connect with the same profile/token for a fresh authenticated session. Room reconnect tokens are not persistent identity.

## Diagnostics and validation

Use **Network** or **F8** in multiplayer. The existing performance DevTools **Network** tab uses the same report: status, endpoint/room, RTT/jitter, tick/patch rate and age, patch sizes, payload/message rates/categories, visible entities/regions, shared views, interpolation samples/corrections, prediction error/replays, server encode and DB timing. Encoded application bytes exclude WebSocket/TCP/TLS framing. Ephemeral storage reports DB latency as unavailable.

Development-only **Network simulation** controls one-way message delay, jitter, input omission, transport interruption and resync. Both directions use bounded FIFO scheduling. Important commands/region deltas are never randomly omitted. WebSocket/TCP remains reliable and ordered; application input omission does not reproduce all UDP/TCP loss behavior. Production hides manipulation controls.

Authenticated `GET /admin/metrics` exposes bounded timing p50/p95/p99/max for simulation, movement, Rapier, AI, replication/AOI, schema encode/enqueue and storage, plus per-client queues/traffic, process memory/CPU and Node event-loop observations. `POST /admin/metrics/reset` clears only profiling windows and requires the same bearer token. Encoding includes synchronous enqueue overhead. Event-loop monitoring uses 20 ms resolution and depends on OS timer behavior.

```sh
# Separate disposable PostgreSQL; never uses the game's database volume.
npm run test:network
npm test
npm run build
npm run build:server

# Ephemeral headless fixture server.
npm run load:network -- --scenario=spread --seconds=20

# PostgreSQL: clustered/spread/300-building base/movement.
npm run load:network:postgres -- --counts=2,4,8 --seconds=20
npm run load:network:postgres -- --counts=8 --seconds=40
```

Fixtures compile separately into ignored `.docker-local/` output and are absent from production images. Synthetic characters are kept alive to retain workload. No fixture grant/teleport commands exist in the public gameplay protocol. Reports include throughput, RTT, patch distributions, CPU/memory samples, simulation frequency and commit latency. Decode errors fail the harness. See [measured results](stage21-network-measurements.md).

Headless clients do not render or run browser prediction: GPU/frame-time and reconciliation measurements require the browser Network panel/profiler. Short local samples do not certify multi-hour leak freedom or Internet latency.

## Mod compatibility and limits

`/session` exposes authoritative content/part hashes and the mod profile. Joins validate protocol/catalog before admission. Unknown definitions fail server-side; existing namespaced IDs and generic AOI paths remain valid. The server still starts with validated vanilla content; loading a custom server gameplay pack remains an inherited limitation. Uploaded client scripts never execute on the server.

Optional 16-player stress is not enabled by the eight-seat cap. Persistent state uses transactional snapshots, not a distributed event log. Huge dense region snapshots are not paged. Server failure still requires recovering/restarting the dedicated process. No PvP raiding, clans, voice, global matchmaking, cross-server transfers or 100-player scaling were added.
