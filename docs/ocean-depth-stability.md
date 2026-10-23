# Ocean shoreline: scene depth precision

The inland-material changes did not address the ocean's depth intersection. Both single-player and multiplayer use a perspective camera with **near 0.06 m / far 24,000 m**. Conventional depth mapping loses precision at long range; nearly coplanar water and shallow beach fragments can quantize to the same depth. Small camera movement, including character interpolation, can then move the apparent intersection. This diagnosis concerns depth artifacts, not animated displacement: the ocean shader never displaced its vertices.

`src/core/Renderer.ts` now enables Three r180's **logarithmicDepthBuffer** for the shared WebGPU/WebGL 2 renderer. Terrain, ocean, props and transparent materials use the same mapping. Camera near/far, render distance, geometry, generation, gameplay and saves are unchanged. No extra passes or render targets are added. Fragment-depth calculation has a cost and can reduce early-depth rejection efficiency, so it was measured rather than assumed free.

## Actual-world comparison

`scripts/ocean-world-check.html` uses the actual `World`, chunk workers, distant terrain, vegetation and preparation queue on **benek1**, camera **(-196, 49, -833)** looking toward **(250, 0, -640)**. WebGPU, 1920×1080, DPR 1, render distance 32, detail 4, generator 2/water 5, adaptation disabled. Each run waits for all queues and 3 s warmup, then measures 10 s with a fixed camera. This is a renderer-world check, not a full gameplay benchmark; lighting is controlled and the user's original view direction/settings are unknown.

| Measurement | Standard | Logarithmic |
| --- | ---: | ---: |
| CPU render submission | 1.947 ms | 2.005 ms |
| Sampled GPU passes | 0.241 ms | 0.353 ms |
| Draw calls | 166 | 166 |
| Submitted triangles | 427,341 | 427,341 |
| Near / middle / horizon chunks | 57 / 32 / 82 | 57 / 32 / 82 |
| p99 frame interval | 8.3 ms | 4.4 ms |

The extra sampled GPU work was **0.112 ms** in this scene. These short single runs do not establish a general FPS improvement or a mobile cost guarantee. The frame-interval difference can include scheduling noise.

[Standard report](ocean-benek1-standard.json), [log report](ocean-benek1-log.json), [before image](ocean-benek1-standard.png), [after image](ocean-benek1-log.png).

An isolated shallow-ocean scene (`scripts/ocean-depth-bench.html`) also compiled and completed on WebGPU and WebGL 2. WebGPU GPU passes: 0.052 → 0.062 ms, three draws / 6,403 triangles unchanged. WebGL 2 logarithmic: 0.949 ms GPU, p99 4.5 ms. Raw: [standard](ocean-depth-standard.json), [log](ocean-depth-log.json), [WebGL](ocean-depth-webgl.json).

Logarithmic depth does not add coastal geometry or change the coast shape. Coarse LOD silhouettes and genuine terrain LOD changes are separate limitations; this change cannot guarantee eliminating every visible shoreline transition.

Validation: **518 tests passed, 3 skipped**; strict TypeScript and production build passed, with the existing large-bundle warning. A focused renderer-factory test verifies the shared depth option and both automatic WebGPU and forced WebGL selection. Fully reload the page to recreate the renderer; no world/save reset is needed.
