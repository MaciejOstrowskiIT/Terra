# Stage 2 delivery

The existing procedural generator, seed algorithm, WebGPU renderer, chunk geometry, biome colors and vegetation generation are retained. The UI typography was enlarged before work on the controller. The original free-flight mode is preserved behind F3.

## Architecture changes

- One `InputManager`, one camera and one render loop serve both modes.
- `PhysicsWorld` asynchronously initializes Rapier WASM and advances it at 1/60 seconds with a five-step catch-up cap. The player uses a position-based kinematic capsule and Rapier's character controller, with render interpolation for its camera.
- Chunk creation/removal emits lifecycle callbacks. The physics manager registers exact visible triangles and creates static colliders in the player's 3×3 neighborhood. The chunk manager retains that neighborhood during debug flight, and movement waits at missing collision boundaries.
- Safe spawn selects deterministic clear, dry terrain, waits for terrain collision, raycasts the real mesh, and checks capsule clearance. Respawn resets the player and beacon without rebuilding terrain.
- A collider-handle registry implements camera-center interaction rays with solid occlusion and a 3 m limit. The demonstration beacon displays a message.
- `PlayerStats` controls stamina; `SurvivalHUD` updates only changed values at 10 Hz. Debug controls expose movement, grounding, velocity, coordinates, chunk, collider count, stamina and optional collider rendering.

## Created files

| File                                        | Responsibility                                           |
| ------------------------------------------- | -------------------------------------------------------- |
| `src/core/InputManager.ts`                  | Shared keyboard, mouse, Pointer Lock and fallback        |
| `src/physics/PhysicsWorld.ts`               | WASM initialization, fixed clock, layers, ground queries |
| `src/physics/TerrainPhysicsManager.ts`      | Terrain/vegetation collider lifecycle                    |
| `src/physics/PhysicsDebugView.ts`           | Optional physics line visualization                      |
| `src/player/PlayerController.ts`            | Capsule movement, gravity, jump, slopes, steps, crouch   |
| `src/player/FirstPersonCameraController.ts` | Smoothed look, eye height and interpolation              |
| `src/player/PlayerSpawnManager.ts`          | Deterministic candidates, ready/clear spawn checks       |
| `src/player/PlayerStats.ts`                 | Configurable health/stamina module                       |
| `src/interaction/InteractionSystem.ts`      | Interaction registry, occlusion, survey beacon           |
| `src/debug/SurvivalHUD.ts`                  | Bars, prompts, messages and player diagnostics           |
| `tests/physics.test.ts`                     | Actual Rapier integration and survival/spawn tests       |
| `vite.config.ts`                            | Separate cacheable Three.js and Rapier bundles           |
| `docs/stage-2.md`                           | This delivery record                                     |
| `docs/terra-stage-2.jpg`                    | Browser verification screenshot                          |

## Modified files

| File                                | Change                                                           |
| ----------------------------------- | ---------------------------------------------------------------- |
| `src/style.css`                     | Larger text, responsive readable panels, survival overlay        |
| `index.html`                        | Survival bars, mode label, interaction prompt, diagnostics       |
| `src/core/Engine.ts`                | Integrates physics, player, spawn, interaction and F3 lifecycle  |
| `src/core/CameraController.ts`      | Preserves flight using shared input/look                         |
| `src/world/ChunkManager.ts`         | Lifecycle hooks and pinned player neighborhood                   |
| `src/main.ts`                       | Partial-initialization cleanup and updated failure guidance      |
| `tests/streaming.test.ts`           | Pinned-player chunk retention and removal callbacks              |
| `package.json`, `package-lock.json` | Rapier compatibility dependency                                  |
| `tsconfig.json`                     | Includes Vite config in strict checks                            |
| `README.md`                         | Setup, updated controls, architecture, verification, limitations |

## Validation and limits

`npm test` runs 36 passing tests. `npm run build` includes the strict TypeScript check. The large physics vendor chunk is expected because the requested compatibility package includes its WASM as base64; it is separate from application code for caching.

Browser checks cover movement and physics through the drag-look fallback because this automation session refuses native Pointer Lock. Direct locked mouse input still needs a manual browser check. Collision is local around the player, not globally active across every rendered chunk. Leaf canopies, grass and bushes are non-solid; trunks use conservative cylinders and rocks use matching convex hulls. No swimming/buoyancy, origin rebasing, adaptive LOD, damage, inventory or multiplayer is included in this stage.
