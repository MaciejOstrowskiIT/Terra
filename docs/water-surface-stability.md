# Water surface stability

For the subsequent ocean-specific depth-buffer fix and the `benek1` world comparison, see [ocean depth stability](ocean-depth-stability.md). The material-only changes below did not resolve that separate cause.

The change is presentation-only: `SurfaceMaterials.ts` and `Water.ts`. World generation, saved water versions, clipping geometry, water levels, swimming and server authority are unchanged.

- Inland ripple phases use world coordinates with constant temporal rates. Local current contributes only a bounded phase offset. Previously time multiplied a spatially varying flow rate; its spatial phase gradient grew with elapsed time, causing increasingly compressed, crawling patterns.
- Fragment derivatives attenuate unresolved ripples at distance. Rain uses lower spatial frequencies with the same attenuation.
- Shallow-water opacity fades between 2.5 and 32 cm of existing interpolated depth. Ripples fade at the bank; foam has low, steady intensity rather than a strongly pulsing edge. No depth texture is sampled.
- A small raster-depth bias reduces nearly coplanar shoreline interference without moving the physical surface.
- The existing 20 km ocean plane recenters on a 256 m grid instead of translating every frame. World-coordinate shading remains anchored through recentering.

There are no new render passes, textures, buffers, geometry subdivisions or per-frame scene scans. This is not a fluid simulation, and does not fix unrelated geometry/LOD discontinuities or transparent-object sorting in every possible scene.

## Controlled measurement

`/scripts/water-surface-bench.html` renders the actual inland material on a fixed **synthetic** river and bank mesh, with a slowly moving camera. Resolution 1920×1080, DPR 1, 3 s warmup and 12 s measurement. This isolates shading; it is not a full-world/game benchmark. GPU values are asynchronous render-pass samples (49 per run), including ground and lighting.

| WebGPU | Before | After |
| --- | ---: | ---: |
| CPU render submission | 0.198 ms | 0.224 ms |
| Sampled GPU passes | 0.062 ms | 0.068 ms |
| p99 frame interval | 4.3 ms | 4.3 ms |
| Draw calls | 3 | 3 |
| Triangles | 15,486 | 15,486 |
| Water vertices | 8,055 | 8,055 |

These are short single-run measurements, not a zero-cost guarantee. The shader adds a small amount of fragment arithmetic in exchange for stable shallow edges and less aliasing; resource counts remain unchanged. WebGL 2 also compiled and completed: 0.173 ms CPU, 0.856 ms GPU, 4.4 ms p99. No WebGL before/after claim is made.

Raw reports: [before](water-surface-before.json), [after](water-surface-after.json), [WebGL 2](water-surface-webgl.json). Visual captures: [before](water-surface-before.png), [after](water-surface-after.png).

Validation: 64 relevant tests passed across six files, including river clipping/continuity, spring generation, underwater transitions, swimming/fishing, ocean anchoring and cleanup. Strict TypeScript and production build passed; existing large-bundle warning remains.
