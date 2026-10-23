# Lightweight water surface detail

`WaterSurfaceDetail.ts` creates one deterministic **128×128 RGBA normal texture**, shared by ocean and inland materials. Two independently rotated/scaled, slowly scrolling samples produce surface normals. Repeat wrapping, linear filtering and mipmaps limit visible tiling and distant aliasing. The map is baked once, not animated on the CPU. Its base allocation is 64 KiB (about 85 KiB including mip levels); references release it when the last material is disposed.

The Schlick-style Fresnel term increases the sky contribution at grazing angles. The existing `Sky` updates horizon/zenith color uniforms, including day/night, cloud tint and underground suppression. This is an analytic sky approximation, **not reflection of trees, buildings or other scene objects**. Standard lighting responds to the perturbed normals. Ocean colors are deeper and its metallic response is removed. Inland depth colors, shore opacity, foam and weather ripples remain; detail strength fades at shallow banks.

No vertex displacement, extra geometry, new render targets or reflection passes are added. The logarithmic scene-depth fix, physical water levels, swimming and all world/save versions are preserved. The texture is code-generated, with no downloaded assets or added libraries.

## Measurements

The existing `water-surface-bench.html` was run before/after at 1920×1080, DPR 1, WebGPU and logarithmic depth, with the same synthetic river, camera animation, three-second warmup and twelve-second sample. These are short single runs; small differences are noise, not evidence of a speedup.

| Isolated scene | Before | After |
| --- | ---: | ---: |
| CPU submission | 0.303 ms | 0.308 ms |
| Sampled GPU passes | 0.098 ms | 0.095 ms |
| p99 interval | 4.4 ms | 4.4 ms |
| Draw calls / triangles | 3 / 15,486 | 3 / 15,486 |
| Water vertices | 8,055 | 8,055 |

[Before](water-detail-before.json), [after](water-detail-after.json), [river screenshot](water-detail-river.png).

The actual-world `benek1` harness at (-196,49,-833) also completed: **166 draws / 427,341 triangles**, matching the prior logarithmic-depth baseline. CPU submission was 2.578 ms vs the preceding baseline's 2.005 ms; sampled GPU was 0.315 ms vs 0.353 ms, p99 7.9 vs 4.4 ms. These runs do not establish unchanged full-world CPU/frame time or a general FPS improvement. The isolated material check showed little CPU difference; a longer full-game capture is needed to attribute the world-run differences. [Raw world report](water-detail-benek1.json), [world screenshot](water-detail-ocean.png), [prior baseline](ocean-benek1-log.json).

Configuration is currently in `WaterSurfaceDetail.ts` (normal scale, scrolling, strength, sky contribution); inland strength and bank fade are in `SurfaceMaterials.ts`. This is deliberately a small shared material extension, without another quality/settings subsystem.

WebGL 2 also completed the final material check: 0.255 ms CPU, 1.174 ms sampled GPU passes, 4.4 ms p99, unchanged draw/triangle/vertex counts. [WebGL report](water-detail-webgl.json). This is a compatibility run, not a before/after comparison on that backend.

Validation: **17 focused tests passed** across texture determinism/normal encoding, reference-counted texture cleanup, ocean anchoring, underwater rendering and river regressions. Strict TypeScript and production build passed, with the existing large-bundle warning.
