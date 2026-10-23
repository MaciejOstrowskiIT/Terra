# Stage 20 — dedicated multiplayer

Stage 21 updates networking/AOI, diagnostics and recovery while preserving these world saves. See [current architecture and configuration](stage-21-networking.md); the original networking measurements/defaults below describe Stage 20.

Multiplayer uses a separate headless Node 24 / Colyseus server, Rapier simulation and PostgreSQL database. The existing single-player Engine and IndexedDB saves stay separate. Local worlds are never silently uploaded; a server character belongs to its server.

## Local Docker

From the repository root, with Docker Desktop running:

```sh
npm run multiplayer:up
```

The helper creates random credentials/configuration only if missing, builds both images and waits for health checks. It runs no automated tests.

- Client: http://localhost:8088/?multiplayer=1
- Server URL: `http://localhost:2572`
- Configuration: `.docker-local/stage20.env`
- Credentials: `.secrets/stage20-postgres-password` and `.secrets/stage20-server-admin-token`
- Logs: `npm run multiplayer:logs`
- Stop: `npm run multiplayer:down` (retains the PostgreSQL volume)

These files are ignored by Git. Preserve credentials with database backups. Replacing an existing PostgreSQL password file does not rotate the database password. Change ports/origins in the local env file if occupied. Rebuild after changing the public client URL. Do not use `down --volumes` to preserve saves.

The join screen has a **Character profile** selector and **New profile** button. For two independent players in the same browser, select a different character profile in each tab. **Display name** only renames the selected character; it does not create a separate identity. The **original character** profile reuses the pre-existing guest token, preserving its inventory and progress. Profile selection is remembered per tab, while profiles and server-specific tokens persist in localStorage. Clearing browser storage loses access to those characters; account recovery is not implemented. Profiles are local guest identities, not password-protected accounts.

Each character can have only one active connection. A second connection receives an explanation instead of silently replacing the character or resetting its inventory. Close the other connection to reuse that character; after an unexpected disconnect, allow up to 20 seconds for the reconnection reservation to expire. Creating a new profile permits an independent simultaneous connection without weakening the server's duplicate-session protection.

Profile update validation: frontend/server strict TypeScript and the Docker production build passed. Two different profiles connected simultaneously from tabs on the same localhost origin (both reported two nearby players). Disconnect retained the selected profile after reload. Attempting the active profile with a different display name showed the actionable duplicate-session explanation. Automated tests were skipped as requested. Only the frontend container was rebuilt; the server/database stayed running.

![Character profile selection and New profile button](stage20-character-profiles.png)

Without Docker: configure PostgreSQL `DATABASE_URL` and the actual Vite `ALLOWED_ORIGINS`, then run `npm run build:server`, `npm run server`, and `npm run dev`. `server:dev` watches compiled output; rebuild after source changes. `ALLOW_EPHEMERAL=1` explicitly enables non-production memory storage without PostgreSQL; it loses characters and guest credentials on restart and is never an automatic fallback.

## Controls

Choose Multiplayer → Connect → Enter shared world. Disconnect leaves the server; Single Player returns to the existing local mode.

| Control | Action |
| --- | --- |
| WASD / mouse | Move / look |
| Shift / C / Space | Sprint / crouch / jump; ascend in water |
| C in water | Dive without the browser Ctrl+W shortcut |
| 1–6 | Select authoritative hotbar slot |
| LMB | Harvest or attack the aimed animal with the equipped item |
| TAB / Pack | Inventory, crafting and equipment |
| B / R | Building mode / rotation; existing snapping and height controls apply |
| F by default | Containers, stations, doors, hatches, ladders and carcasses |
| LMB with fishing rod | Hold to charge, release to cast; hold again to hook/reel |
| ESC / TAB in overlay | Close the overlay |
| Network | Connection, bandwidth, update and reconciliation counters |

Interaction uses the existing saved F/G/Q preference. Inventory and station screens do not pause a shared world or protect the player from threats. Crafting, smelting, fire management, storage and equipment reuse the existing UI and definitions. Development builds also expose input latency/jitter/omission controls and simulated disconnect/reconnect. Input omission is not transport packet-loss measurement; these controls are absent from production builds.

## Architecture and significant files

| Layer | Files and ownership |
| --- | --- |
| Shared network | `src/network/Protocol.ts`, `State.ts`, `GameplayState.ts`, `ContentManifest.ts`: strict commands, protocol/content matching and authoritative DTOs |
| Server session | `server/Server.ts`, `GameRoom.ts`, `Config.ts`, `index.ts`: authentication, one room/world, fixed ticks, bounded queues, reconnection and metrics |
| Authoritative gameplay | `server/Simulation.ts`, `AuthorityDomain.ts`, `ServerWildlife.ts`, `ServerCombat.ts`: physics, validated intents, AI, survival and PvE |
| Worker streaming | `server/TerrainStreaming.ts`, `TerrainWorker.ts`: Node worker generation, union of player collision neighborhoods |
| Persistence | `server/Database.ts`: migrations, credentials, world lock and transactional snapshots |
| Client connection/UI | `src/network/MultiplayerSession.ts`, `MultiplayerUI.ts`, `RemoteProjection.ts`: connection screen and server-backed UI read model |
| Client rendering | `MultiplayerGame.ts`, `ClientPrediction.ts`, `Interpolation.ts`, `RemotePlayers.ts`, `RemoteWildlife.ts`, `RemoteProjectiles.ts` |
| Deployment | `Dockerfile`, `compose.yaml`, `scripts/build-server.mjs`, `scripts/setup-multiplayer.mjs`, `deploy/*`, `.github/workflows/deploy.yaml` |

Shared domain code includes terrain generation, registries, inventory transactions, crafting reservations, stations, harvesting, survival, weather, existing wildlife AI, armor formulas, fishing and the character controller. Narrow structural service contexts remove browser persistence dependencies. Fishing trajectory validation was extracted to `src/fishing/FishingTrajectory.ts`. Rendering, input, audio, particles and meshes remain client-side. No monorepo migration or duplicate inventory was introduced.

The room defaults to 30 fixed ticks/s and 15 network updates/s with at most four catch-up steps. The client sends numbered inputs, never authoritative positions, health, damage or item grants. One input is consumed per tick, so flooding cannot grant extra movement time. Prediction restores server velocity/swimming/climbing state and replays unacknowledged inputs. Remote avatars have bounded 120 ms interpolation; physics is reconciled instead of assuming exact lockstep.

The server verifies procedural resources, tools, reach, cooldowns and solid-target visibility; serializes simultaneous harvesting and transfers; validates terrain/water/support/snap/collision rules; and owns crafting queues, smelting, fire jobs, equipment upgrades, death bags, survival and fishing rewards. Wildlife AI and PvE impacts execute once. Server ballistic arrows have replicated visual instances. PvP damage is disabled.

Clients generate terrain from the authoritative seed/version. A Node worker generates server collision data, with a union of 3×3 neighborhoods for active players. Players use 384/448 m AOI hysteresis; animals/projectiles use 224/256 m. Nearby structure/mutation read models arrive at approximately 1 Hz or after committed gameplay actions. Animal/projectile motion uses schema patches. Container contents are sent only within interaction range. No full terrain meshes or infinite-world snapshots are broadcast per tick.

## Persistence and failures

Server-issued random bearer tokens are stored as SHA-256 hashes in PostgreSQL, separately from stable player UUIDs and transient connection IDs. Simultaneous duplicate identities are rejected. A dropped connection has a 20-second reconnection reservation; the character stays in the world with movement/fishing input stopped.

Database schema v1 stores guest identities, canonical world mutation snapshots and per-world player profiles. A PostgreSQL advisory lock prevents two processes owning the same WORLD_ID. Metadata checks reject changes to seed, generator configuration or gameplay manifest under an existing world ID. Choose a new WORLD_ID for an intentionally new world; future content-changing save migrations need explicit migration logic.

Important gameplay changes commit world/player state in one database transaction before confirming rewards. Existing inventory services stage their own atomic operations; the entire room is not cloned per command. A failed or uncertain commit faults the room, disconnects clients and reports unhealthy. An uncertain in-memory state is never autosaved over PostgreSQL; restart recovers committed state.

Movement snapshots are periodic (15 seconds), plus normal leave and graceful shutdown. A hard crash can lose recent movement, while committed inventory rewards remain recoverable. Meshes, particles and in-flight projectiles are not persisted. Transient fishing casts cancel on disconnect; completed catches and counters persist. Offline characters do not simulate needs. Stations/weather/world time continue while the server runs and pause when it stops.

Back up PostgreSQL with pg_dump and retain configuration/secret files. Browser IndexedDB is not a multiplayer backup.

## Configuration and production deployment

| Setting | Purpose |
| --- | --- |
| WORLD_ID / WORLD_SEED | Stable database world key / procedural seed |
| GENERATOR_VERSION | 1 or 2; default 2 |
| MAX_PLAYERS | 2–8; default 8 |
| TICK_RATE / PATCH_RATE | Independently configurable; defaults 30 / 15 |
| ALLOWED_ORIGINS | Exact comma-separated frontend origins |
| DATABASE_URL | PostgreSQL; never a VITE variable |
| DB_PASSWORD_FILE / ADMIN_TOKEN_FILE | Docker secrets; production requires database access and a 32+ character admin token |
| VITE_GAME_SERVER_URL | Optional public default endpoint compiled into the frontend; the form also accepts a URL |
| HTTP_PORT / GAME_SERVER_PORT | Local helper binds 8088 / 2572 to loopback |

On the Proxmox VM, extend the existing persistent `/opt/terra/.env` using `deploy/production.env.example`, create PostgreSQL/admin secret files, and set `COMPOSE_PROFILES=tunnel,multiplayer` (or just multiplayer when cloudflared runs separately). The multiplayer profile is opt-in, preserving existing frontend-only deployment. `deploy/multiplayer.env.example` provides an alternative manual local configuration using ports 8080/2567.

Add two public hostnames to the existing Cloudflare Tunnel:

- game.maciejostrowski.dev → http://app:8080
- api.game.maciejostrowski.dev → http://game-server:2567

These service names require cloudflared on the Compose network. A host-level tunnel uses the published loopback ports. The browser connects to `https://api.game.maciejostrowski.dev`; the SDK upgrades to WSS. Preserve complete dynamic WebSocket paths. Do not cache guest/session/matchmaking routes. See `deploy/cloudflare-multiplayer.example.yaml` and `deploy/game-api.nginx.example.conf` for tunnel/proxy configuration, upgrade headers and idle timeouts.

PostgreSQL has no published host port. Client/server containers run without root, with resource limits, read-only roots, health checks, restart policies and a persistent database volume. `/healthz` is minimal/public. `/admin/metrics` needs `Authorization: Bearer <admin-token>` and provides tick, physics, AI, action/database timing, memory and event-loop delay. Never put secrets in a frontend bundle, URL, Git or logs.

GitHub Actions handles both master and main: checks/builds → two immutable GHCR digests → existing self-hosted terra-deploy Linux runner → Compose health checks with image rollback. CI retains its test gate; local tests were stopped at the user's request. Configure runner/GHCR access, production environment, persistent .env, secret files and Cloudflare hostnames before production deployment. This implementation did not push or deploy externally.

## Remaining limitations

- Network/session, movement, shared-world, shared-gameplay and persistence/deployment layers are implemented; full production acceptance still needs public WSS and broader gameplay/load validation.
- Multiplayer currently uses the surface world with `caveVersion: 0`. Single-player caves remain available, but multiplayer cave colliders, dungeon loot and POIs are not ported. Client-only decorative caves are not presented as working underground gameplay.
- Server startup uses vanilla content. Incompatible gameplay mods are rejected; server profile loading and uploaded client plugins are not implemented. Definition hashing tolerates insignificant cross-runtime floating-point differences.
- This is cooperative: storage/demolition use domain/proximity rules without ownership, locks or permissions. Player-to-player collision and PvP/raiding are disabled.
- Ranged PvE uses fixed draw duration, not the complete advanced single-player charge/block/parry/dodge controls or lag compensation. Remote equipment is represented by simple models.
- Respawn uses shared safe surface spawn; multiplayer sleeping-bag binding is not included. Single-player fly/teleport/developer grants are unavailable.
- Multiplayer has its own Network HUD and shared diagnostic counters, not the complete single-player DevTools suite. Application message counters exclude transport framing/handshake overhead and do not infer packet loss or one-way latency.
- Whole canonical mutation/player snapshots target 2–8 players, not distributed large-world scaling. HTTP rate limiting trusts the immediate peer; clients behind one tunnel share that budget.
- No sustained eight-player FPS guarantee or external Cloudflare WSS result is claimed.

## Validation record

Before the request to skip further tests, eight PostgreSQL-backed checks passed across `tests/multiplayer.test.ts` and `tests/postgres.test.ts`, covering two SDK clients, identity/rejection, movement, resource contention, crafting and database rollback/recovery. These results predate final fixes and do not establish a fully passing final regression suite.

After that instruction, no further automated tests were run. Completion checks comprise strict TypeScript/server and frontend compilation, Docker image builds, service health and manual browser startup. The first real browser-to-Docker connection found a cross-runtime content fingerprint mismatch; meaningful numeric precision now removes that mismatch. The delivery response records the final local runtime result.

Final local completion (2026-10-21): strict frontend/server TypeScript and both production builds passed; both Docker images rebuilt successfully; frontend, server and PostgreSQL reported healthy. Two independent browser guests connected, movement/respawn were observed, and the same saved credentials reconnected after container replacement. A brief two-client localhost observation showed 15 updates/s, about 1–4 ms RTT and roughly 1 ms server tick; this is not an eight-player load benchmark. Initial multiplayer network modules are lazy-loaded so single-player does not load the SDK/game session until requested. Existing large Three.js/Rapier bundle warnings remain.

![Two browser guests in the same Docker-hosted world with authoritative movement and Network HUD](stage20-multiplayer.png)

### Multiplayer hit detection and harvesting feedback

Multiplayer melee now uses the existing `HitboxSystem` profiles and fixed-step active swing arcs rather than a single ray against the animal's navigation capsule. `HitboxSystem` accepts narrow simulation contracts and imports only Three.js math, allowing the same geometry queries on the headless server. Client attack requests can describe a swing without requiring a preselected target; the server validates equipment, stamina, cooldown, reach and solid occlusion, then resolves the actual contact. Projectiles use the same hit volumes. Inventory/health rewards remain server-owned.

Committed transient feedback events now feed the existing `GatheringHUD`, `HarvestEffects` and `CombatFeedbackSystem`: resource health, target health, damage numbers, confirmed hit marker/audio, debris, resource recoil and falling trees. Other nearby clients receive the same confirmed hit/removal; late joins recover mutations from snapshots without replaying old particles. Fast mouse clicks are consumed even if released between render frames. Invalid actions display the server's rejection reason. No additional automated tests were run for this correction; strict type checks and Docker production builds passed.

The same correction also repairs world-clock restoration: the shared clock/fire service keeps player needs disabled and clears only its dummy death state when reading older saves. Player survival profiles are untouched. Server fixed-step accumulation now retains bounded time spent awaiting commits, and client attack cadence includes one server-tick margin. This avoids early cooldown rejections caused by persistence timing. Sky time follows the authoritative survival clock.

Manual runtime confirmation after this correction: an unarmed strike against a wolf produced a server-confirmed 6-damage feedback event and floating damage number in the production Docker client. The stored damaged tree was independently read as 24/120 HP, confirming that its earlier symptom was missing client feedback. The recovered world clock was stored with dead=false. No automated tests were run. Both strict TypeScript production builds and container health checks passed.

![Server-confirmed wolf hit in the multiplayer client](stage20-combat-hit.png)
