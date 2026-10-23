# AGENTS.md — Survival Game

## Project context
Browser-based 3D survival game inspired by Rust and Valheim. Existing systems may include procedural seeded terrain, chunks/biomes, caves, rivers, swimming/fishing, weather, wildlife, combat, inventory/crafting, building, modding, persistence and multiplayer. **Inspect the repository to verify what actually exists; this list is context, not proof of implementation.**

## Stack
- TypeScript (strict), Vite, Three.js `WebGPURenderer` (WebGL fallback where supported)
- Rapier physics, Web Workers for heavy world generation
- Colyseus / Node.js authoritative multiplayer, PostgreSQL
- IndexedDB for offline single-player, Docker / GitHub Actions for deployment
- Follow the repository's actual dependencies and conventions; do not install replacements without reason.

## Workflow — optimize quality and token usage
1. Read only the relevant files and nearby call sites before editing. Search for symbols; avoid dumping the entire repo.
2. State a brief implementation plan for multi-file tasks (max 5 bullets), then implement. Do not stop at a plan.
3. Reuse existing services, registries, types, events, UI patterns and tests. Avoid parallel implementations or broad rewrites.
4. Keep changes scoped to the requested stage. Do not add unrelated features or speculative abstractions.
5. Edit incrementally. Prefer small, reviewable patches rather than replacing large files.
6. Run the most relevant tests/typecheck first; run the production build before finishing if practical.
7. Final response: concise summary, key files, tests/build result, and any limitations. Do not paste entire files or long logs unless requested.
8. If blocked, report the concrete blocker and what has been verified; do not invent successful validation.

## Architecture rules
- Separate domain simulation, rendering, networking and persistence.
- Keep deterministic world generation keyed by seed, generator version and stable coordinates/IDs. Never use unseeded randomness for persistent generation.
- Preserve backward compatibility with existing world/player saves; use explicit schema and generator versions for changes.
- In multiplayer, the server owns movement validation, inventory, resources, crafting, combat, buildings, AI and persistent world mutations. Clients render, send inputs and may predict presentation/movement; never trust client-granted rewards or damage.
- Make reward and inventory mutations atomic and retry-safe; avoid duplicated items/XP on reconnect or concurrent actions.
- Maintain single-player compatibility unless the task explicitly changes it.
- Reuse existing mod APIs and namespaced IDs; validate mod data. Do not execute untrusted mod code implicitly.

## Performance rules
- Preserve chunk/LOD streaming and worker offloading. Avoid expensive per-frame allocations, full-scene scans or blocking I/O.
- Use instancing, shared geometry/materials and explicit GPU/physics resource disposal when appropriate.
- Instrument and measure suspected bottlenecks before broad optimization. Never fabricate benchmark results.
- Match collision geometry and traversal logic to rendered terrain, water openings and building pieces.

## Code quality
- TypeScript strict, no `any` unless unavoidable and justified.
- Prefer clear, simple loops and explicit control flow over clever abstractions.
- Handle cleanup for event listeners, timers, workers, physics bodies and Three.js resources.
- Add focused tests for deterministic generation, transaction correctness, persistence and network authority when touched.
- Follow existing formatting/linting and file naming.

## Definition of done
- Requested feature works in the actual project and integrates with existing gameplay.
- Relevant tests/typecheck pass, or failures are clearly reported.
- No known regressions in save compatibility, multiplayer authority or resource lifecycle.
- README updated only when setup, public controls or architecture meaningfully change.

## Communication
- Be concise. No motivational filler, repeated stack descriptions or oversized roadmaps.
- Ask questions only when a missing decision genuinely blocks a safe implementation; otherwise make a reasonable choice and state it.
