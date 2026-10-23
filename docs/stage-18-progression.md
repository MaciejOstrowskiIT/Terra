# Stage 18 — Character progression, skills and perks

Progression uses the existing inventory, crafting reservations, equipment slots, survival stats, damage/hitboxes, station queues, world record and Colyseus command transactions. It does not change terrain generation or create a second inventory/stat simulation.

## Controls

- **K** or **Skills** opens the character panel in single-player and multiplayer. **K / Escape** closes it. Choose a discipline to inspect its XP bar and interactive perk branch; prerequisite links navigate to dependent branches. Unlock buttons show the actual blocking requirement.
- **TAB** retains existing head/chest/legs equipment slots, hotbar equipment and durability. It now displays derived character attributes and weapon damage, damage type, reach and stamina cost. The K panel also shows equipment and durability.
- Level-up notifications announce the new character level and available perk points. Skill XP notifications accompany successful actions.
- **F10 → Progression** adds bounded XP history and counters to the existing performance tools. Development K panels expose a saved **+100 XP** control for the selected skill in single-player only. There is no multiplayer XP-grant command. Authenticated `/admin/metrics` includes per-character progression metrics and recent events.

Single-player pauses while K is open. Multiplayer continues on the server, so the panel does not provide combat protection.

## Shared domain

`src/progression/ProgressionRegistry.ts` defines 15 disciplines: Woodcutting, Mining, Foraging, Swords, Axes, Spears, Archery, Defense, Swimming, Endurance, Fishing, Smithing, Crafting, Building and Hunting / Cooking. It also defines 15 initial multi-rank perks, cross-branch prerequisites and modifier validation.

`ProgressionService.ts` owns versioned XP/perks, point spending, deterministic thresholds, anti-repeat receipts and rate windows. Rendering and persistence are consumers. Levels start at 1 and cap at 100. Each successive skill level costs `floor(75 + 25 * level^1.45)` XP; the cumulative 100-entry table is precomputed once. Character level is `min(50, 1 + floor(sum(skillLevel - 1) / 3))`; every character level after 1 earns one perk point. Points are derived from earned level minus purchased ranks, never accepted from a client or blindly loaded from a save. Prerequisites, skill levels, cost and maximum rank are checked again when buying a perk.

`CharacterAttributes.ts` derives cached maxima and multipliers from skills, purchased perks, equipment bonuses and existing item upgrades. Health/stamina/oxygen are additive points; other bonuses are additive fractions. Final limits: maxima 500, damage/harvesting 2×, movement 1.35×, crafting 3×, additional armor 50%. Existing armor still protects by hit location/damage type; additional protection combines multiplicatively. Sword/axe/spear/archery skill and perk damage applies to the corresponding equipped weapon. Unarmed/club practice uses Defense. Equipping or leveling never refills health/stamina/oxygen.

Player movement, swimming, oxygen drain/recovery, healing limits, harvesting damage, crafting completion times and actual combat damage use these derived values. Harvest efficiency increases damage per strike while preserving a resource's finite total item yield. Crafting captures speed at enqueue and persists it; existing jobs without a speed still finish at their original duration. Station job ownership is persisted so automatic/offline completion credits the original character, including PostgreSQL's offline player draft.

## Rewards and anti-farming

Only successful domain operations award XP:

| Action | Reward |
| --- | --- |
| Resource damage | `floor(actual damage / 3)`, minimum 1, maximum 50; tree/rock/bush select the relevant skill |
| Collected food | 15 Foraging XP per successful collection |
| Successful animal hit | Up to 35 weapon XP; a kill adds 40 Hunting / Cooking XP |
| Damage taken from an animal | Up to 20 Defense XP; missed attacks/empty blocks award none |
| Active swimming / sprinting | 12 XP per 25 m of validated controller displacement |
| Successful catch | 45 Fishing XP, after inventory insertion |
| Completed hand/station recipe | `max(5, floor(craftTime * 2)) * quantity`, capped at 300; forge/furnace/kiln work selects Smithing |
| Completed cooking | 15 Hunting / Cooking XP per item; source/owner retained in the fire job |
| Paid building placement | 25 Building XP; the same 4 m area cannot reward again for 10 simulation minutes |

XP has a persisted **1,200 per skill per 60 simulation seconds** ceiling. Clock rollback cannot reset it. A bounded 256-source receipt history rejects recent duplicate rewards; underlying resource health/removal, carcass generation, catch counter, crafting reservation removal and authoritative action receipts provide durable operation-specific prevention after that history rotates. Failed inventory insertion, failed placement, cancelled recipes and replayed commands grant nothing. Building cooldowns retain 128 recent cells. Movement excludes teleports, falling, idle input, pushing against a wall and client prediction/reconciliation replay. This is bounded exploit resistance rather than detection of every possible automation macro.

## Network and saves

Protocol **3** adds an `unlockPerk` intent containing only a perk ID. There is no XP/level/attribute/rank submission API. The server evaluates effects and saves progression together with inventory/world consequences through the existing serialized durable commit. Retries use the existing action receipts. Private gameplay messages carry XP/perks and bounded diagnostics; anti-exploit receipts and rate windows remain server-only. Authoritative movement snapshots carry cached attributes so prediction uses server maxima/speed before replay.

Single-player adds optional `progression: { version: 1, ... }` to the existing atomic IndexedDB world record. Multiplayer adds the same optional field to the existing player JSONB record; no destructive database migration is needed. Worlds/postgres schema remain version 12/1 respectively. Old records lacking progression start at skill level 1 and keep their supplies, structures, position and generator. No retroactive XP is inferred from inventories. Death retains progression. Reload restores budgets/receipts, and closed-game time does not advance.

The full connection fingerprint includes skills/perks/modifiers. The persisted world fingerprint retains its pre-progression catalog shape, excluding these additive character definitions, so an existing vanilla Stage 20/21 world loads without resetting it. Actual item/recipe/world/mod-profile mismatches still fail closed. Upgrade both server and client together; old protocol-2 clients cannot join.

## Mod API and configuration

API 1 gains `api.skills`, `api.perks`, `api.progressionModifiers` with the same startup `register/get/all/patch` lifecycle, namespaced IDs, manifest validation and atomic catalog commit as existing registries. JSON uses `content.skills`, `content.perks`, `content.progressionModifiers`. Skills list trusted existing activity IDs; attaching a new skill to `foraging`, for example, makes actual food/fiber collection teach it. Arbitrary client event names cannot create server XP. Perk cycles, invalid references, ranks, costs, non-finite multipliers and invalid attribute bonuses are rejected. Items may define `attributes` bonuses using the same attribute keys.

The disabled example `public/mods/progression-example/mod.json` registers Botany, a two-rank perk and a skill-specific XP modifier. Enable it in `public/mods/mods.json` for a matching client build; existing mod profile compatibility rules still apply, so use a new modded world when enabling a new profile.

The dedicated server optionally reads **`MODS_DIRECTORY`**, an operator-selected folder containing `mods.json` and the same JSON packs. This reuses `loadModPacks`; paths/symlinks must resolve inside that directory, files are bounded to 64 KiB, and executable plugins are rejected. For Docker mount the folder read-only and set the variable, for example through a Compose override:

```yaml
services:
  game-server:
    environment:
      MODS_DIRECTORY: /app/mods
    volumes:
      - ./public/mods:/app/mods:ro
```

The client must have the identical enabled data packs. Restart after changing definitions. Server-side TypeScript plugins remain unsupported; use validated JSON packs for shared games.

## Performance and validation

Thresholds are cached, attributes refresh only on progression/inventory/selection revisions, and actions drive notifications/render updates. There are no per-frame skill simulations or full-world XP scans. Recent event history is bounded to 64 entries; multiplayer diagnostics send the latest 16. Particles/rendering/chunk generation remain unchanged.

Commands:

```sh
npm run typecheck
npm run typecheck:server
npm test
npm run test:progression
npm run build
npm run build:server
```

`test:progression` reuses the existing disposable PostgreSQL harness, including real Colyseus clients, durable crafting retries, point spending, private synchronization, station completion after logout, restart recovery, seed isolation, IndexedDB atomic records, old-save compatibility, modifiers, attribute stacking, malformed state and JSON-only server mod loading. It does not alter the human-played world. Headless tests are not GPU FPS measurements.

Validation on 2026-10-22: **457 passed / 3 skipped** in the normal suite; **25 passed** in the isolated PostgreSQL run (covering the database-only check separately). Strict frontend/server TypeScript and production client/server builds passed. Vite retains its existing large Three.js/Rapier bundle-size warnings. The running pre-upgrade vanilla world fingerprint was compared directly with Stage 18's compatibility fingerprint and matched exactly. K, Escape, skill selection and prerequisite navigation were checked in the production browser preview.

The production Docker client also connected to the upgraded existing server using a separate preview character. Live Defense XP arrived from real wolf attacks and remained visible after death/respawn; the K panel rendered the server state and the browser reported no console errors. Preview screenshots: [perk/attribute panel](stage18-progression-ui.png), [multiplayer panel](stage18-progression-multiplayer.png). The preview session was disconnected after checking it.

## Limits

No respec, skill decay, XP penalty on death, cosmetic skill animations or account-wide shared progression. Perks use compact prerequisite branches rather than a freely pannable graph. Weapon statistics show current character bonuses; armor effects retain existing three-slot equipment. Existing surface-only multiplayer scope is unchanged. Numeric balance is deliberately centralized and can be tuned through definitions/modifiers after playtesting.
