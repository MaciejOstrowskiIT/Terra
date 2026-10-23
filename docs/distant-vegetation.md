# Distant forests

`World.distant.vegetation` adds local presentation to the existing independent terrain tiles. It does not increase the detailed/middle chunk footprint or create gameplay entities. No dependency, renderer, world/save version or network protocol was changed.

## Generation and rendering

- The existing distant-terrain worker reuses 256 of its height/slope/biome samples per tile. `TreeHabitat` shares the actual near-vegetation habitat/species rules without changing near RNG consumption, resource IDs or placement. Seed, generator version and tile coordinates determine stands and their priority. Additional height/water checks keep offset roots on land.
- Each stand has four opaque, 15-triangle crown/trunk instances. Each terrain tile owns one `InstancedMesh`, with static instance buffers and one shared Lambert node material. There are no individual tree Object3Ds, alpha-blended billboards, textures, wind animation, shadow passes, colliders, AI or interactions.
- NEAR uses existing trees. New proxies grow over the same 90 m band in which full trees fade (normally 166–256 m). MID retains four crowns; two secondary crowns collapse smoothly from 800–1400 m; another collapses from 1600–2200 m. HORIZON retains one wider silhouette until the 3400–4000 m outer fade. Legacy v1 suppresses proxies over loaded detailed-chunk footprints because its near trees do not use the v2 fade.
- Three.js frustum culling uses precomputed instance bounds, expanded for shader displacement. Tile distance checks run at 2 Hz or after an area/range change, with a 64 m hysteresis margin. No per-tree transforms, sorting or generation runs per frame. TSL morphs unit geometry before instancing; root translation is applied exactly once.
- Forest generation uses the existing one-job horizon queue, epoch rejection and tile lifetime. Only one horizon response is attached per frame. Unload/reset returns slots to a bounded pool; eviction/full disposal frees resources. Stable fixed-capacity attributes avoid recurring builds when slots are reused. The transferred matrix source is released after upload setup. See [vegetation pooling](vegetation-pooling.md) for current lifetime and buffer budgets.
- Scene fog and existing hemisphere/directional lighting apply to forests. Range is bounded by the chosen landscape distance and a 4000 m vegetation cap; horizon terrain may extend farther.

## Adaptive quality and controls

Settings → Rendering (and multiplayer → Graphics / view distance) exposes **Distant forests** and **Adaptive forest quality**. These two diagnostic toggles are session-local. Landscape distance and Object detail reach continue to use the existing saved graphics preferences.

Quality samples sustained frame pressure over 2-second windows, using the existing target FPS. It reduces stand density by 20% after sustained pressure, with a 4-second cooldown; recovery requires 12 seconds of headroom and adds only 10%. A smoothed uniform controls density and range. Seeded priorities permit prefix instance counts to reduce actual vertex submissions without rebuilding buffers. Nearby full trees and all authoritative simulation remain unchanged. Large suspension gaps are ignored; sustained low FPS still reduces quality. This is a frame-pressure heuristic, not an isolated GPU-pass timer or a hardware-independent 0.5 ms guarantee.

The profiler exposes `forest.patches`, `forest.clusters`, `forest.triangles`, `forest.bytes`, `forest.quality`, `forest.updateMs`, `forest.attachMs` and `forest.generationMs`. Forest meshes appear under Vegetation / distant-forest in the scene inspector. Cluster/triangle counters include distance-eligible tiles before frustum culling and shader tier collapse; renderer draw/triangle totals are the actual submitted work. Bytes estimate resident attribute/matrix buffers, not total browser/GPU memory.

## Reproduction

Run `npm run dev`, then open `/scripts/vegetation-bench.html?ab=1&yaw=-1.2`. This uses the actual World, workers and renderer at 1280×720, DPR 1, seed alpine-2408, position 137/180/292, hour 9, 4096 m landscape distance, detail radius 3, 160 m simulation and object detail 1. It waits for streaming, warms up, then alternates off/on/off/on for 10 seconds each, with 2-second transition warmups. Automatic forest scaling is disabled for a repeatable maximum-quality comparison. The off phases isolate rendering cost; they retain the generated forest buffers and therefore do not represent zero forest-generation cost.

GPU measurements use the existing asynchronous timestamp collector (4 Hz); CPU submission and world-update durations are separate. No GPU time is substituted with CPU time on unsupported devices. Let the run finish without screenshots, source edits or other workloads; inspection during a sample can perturb frame intervals. `Hide metrics` provides a clean screenshot. `&travel=1` instead moves 800 m over a 10-second sample. `&renderer=webgl` verifies the actual WebGL 2 fallback. `&shader=1` exposes an optional shader-inspection button and keeps the scene alive.

## Recorded measurements

These measurements describe the initial distant-forest implementation before [mesh pooling](vegetation-pooling.md); pooled fixed-capacity attributes have a different buffer footprint.

Final WebGPU A/B, same fixed camera and settings, two off/on pairs:

| Metric | Forest rendering off | Forest rendering on |
| --- | ---: | ---: |
| Mean FPS (refresh limited) | 239.44 | 239.54 |
| Mean CPU render submission | 1.909 ms | 1.963 ms |
| Mean sampled GPU render passes | 0.131 ms | 0.155 ms |
| p95 frame interval | 4.3 ms | 4.3 ms |
| Frames over 50 ms, 20 seconds each | 0 | 0 |
| Draw calls | 231 | 255 |
| Submitted triangles | 506,068 | 614,008 |
| Full / middle / horizon tiles | 37 / 20 / 88 | 37 / 20 / 88 |

Observed incremental steady rendering cost: approximately **0.024 ms GPU** and **0.053 ms CPU submission**, below the requested 0.5 ms budget in this scene. CPU timing varied between the paired runs; it is not a precise hardware-independent cost. Refresh-limited FPS cannot establish the maximum achievable FPS. No mobile performance guarantee is made.

Resident forest attribute buffers were 5,865,020 bytes (5.59 MiB), down from 55,911,600 bytes for the initial expanded-vertex prototype. Across 88 terrain jobs, forest generation averaged 2.56 ms per tile, maximum 9.1 ms, in the worker; the full heightfield+forest job averaged 38.93 ms. Forest attachment on the main thread peaked at 0.2 ms. These worker times are not per-frame rendering times.

An identical 800 m / 10 s travel comparison measured 201.9 FPS off versus 202.2 FPS on. Both runs had **17 intervals over 50 ms**, with p99 around 50 ms; existing chunk streaming/initial renderer work still hitches at this artificial 80 m/s travel speed. Forest GPU time increased by about 0.028 ms, and forest attachment remained at or below 0.2 ms. This sample shows no additional hitch count from rendering forests, not a guarantee of hitch-free exploration. Existing chunk hysteresis produced 41 full + 16 middle chunks in both runs.

The actual WebGL 2 fallback also completed streaming and rendering: 238.6 FPS, 255 draws, 614,008 triangles, no frames over 50 ms in the stationary sample. This is a compatibility check, not a WebGL on/off cost comparison.

Raw reports: [final A/B](distant-vegetation-final-ab.json), [travel on](distant-vegetation-travel.json), [travel off](distant-vegetation-travel-off.json), [WebGL 2](distant-vegetation-webgl.json). [Screenshot](distant-vegetation-4km.png). Final validation: **506 tests passed, 3 skipped**; strict client/server TypeScript and both production builds passed. The existing bundle-size warning remains.

## Tradeoffs

These are approximate stands, not one-to-one impostors of persistent resource trees. Individual felled trees and small clearings are not reflected in the distant aggregate; exact mutations reappear with full nearby chunks. Fine foliage, species shapes and terrain conformity are deliberately approximate. Sampling and instancing are bounded but not free, especially with unusually large terrain tile settings. Enabling forests does not fix unrelated physics, UI, shader-compilation or chunk-streaming spikes. Mobile hardware and all world seeds are not performance-certified by a desktop benchmark.
