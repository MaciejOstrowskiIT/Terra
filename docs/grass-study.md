# blankgrass — isolated meadow study

Open `/?seed=blankgrass`. It reserves a flat, dry sandbox, reusing the `blank` heightmap/collision pipeline and excluding normal vegetation, caves and wildlife. Other seeds retain their existing generators. This is a local single-player visual prototype, not a global vegetation rollout.

The 40 × 40 m plot is centered at X=8, Z=-10, at sea level +8. **Before / Przed** shows the existing gray sandbox terrain and 32 representative clumps using the existing grass model/material. **After / Po** shows a vertex-colored green ground overlay with natural color patches, a winding sparse footpath, curved/tapered indexed blades, purple flowers and shader wind. Neither version changes collision or persistent mutations. The new ground blends into the gray sandbox along the plot boundary.

The React panel offers density 0–2×, distance 8–100 m, wind 0–1, reset camera and Explore. These settings are temporary study controls, not world-generation parameters. Density updates existing instance buffers only on change. Distance currently shrinks distant blades into the ground in the shader; it is a visual fade, not yet a full grass streaming/LOD system. No transparent grass cards, per-blade objects, physics or per-frame CPU transforms are used. Flowers are a separate instanced batch. Grass has no dynamic shadows in this prototype.

**Compare performance A/B** resets the camera, disables adaptive quality for the run, warms both material variants, then measures A/B/A/B. Each phase discards 90 frames and collects 180 frame intervals; rows aggregate two phases per variant. The panel reports frame interval, P95, draw calls, triangles and render-buffer resolution. It does not report isolated CPU/GPU time. Keep the tab active. Slider changes invalidate the old comparison.

## Recorded comparison — 2026-10-25

In-app browser, WebGPU, render buffer 1280 × 720; fixed camera X=5, Y=10.1, Z=8 looking at X=8, Y=8.3, Z=-12; density 1×, distance 55 m, wind 0.6. The prototype contained 10,851 grass clumps. Startup construction measured 20.9 ms in this run (including deterministic scatter and instance initialization; shader compilation is separate).

| Variant | FPS | Mean frame interval | P95 | Draw calls | Triangles |
|---|---:|---:|---:|---:|---:|
| Before | 239 | 4.18 ms | 4.30 ms | 32 | 44,857 |
| After | 239 | 4.18 ms | 4.30 ms | 34 | 439,742 |

The added plot costs **2 additional draw calls and 394,885 submitted triangles** in this camera. Both variants reached the observed 240 Hz/frame-rate ceiling, so the unchanged FPS does **not** establish zero GPU overhead or prove a sub-0.5 ms GPU cost. There is no tablet/phone GPU benchmark yet. This bounded plot is not evidence that dense grass can be enabled across all loaded chunks at the same cost.

Before extending this to normal biomes: measure GPU headroom on desktop and mobile, implement distance-compacted instance budgets/LOD, foundation/water exclusion and full terrain-height conformity, then expose persistent local graphics controls. The current study intentionally keeps those outside its scope.

## Files and validation

- `src/world/GrassStudyData.ts`: deterministic scatter, path and ground palette.
- `src/world/GrassStudyRenderer.ts`: bounded meshes, shared materials, GPU wind/fade and cleanup.
- `src/world/SandboxSeed.ts`, `TerrainGenerator.ts`, `BiomeGenerator.ts`: reserved flat-seed behavior.
- `src/world/World.ts`: seed-specific renderer lifecycle.
- `src/ui/react/features/grass/GrassStudyPanel.tsx` and `grass-study.css`: React preview/benchmark controls, loaded only for this seed.
- `src/ui/GameUICoordinator.ts`: lazy panel lifecycle.
- Existing blank checks in weather, underground, animal spawning and the engine also recognize the new sandbox seed.

Validation: **673 tests passed, 3 skipped**; client production build and server TypeScript checks passed. New tests cover sandbox versions/LOD, deterministic bounded scatter, terrain color blending, triangle budgets and finite normals. Browser verification showed both variants, successful A/B/A/B measurements and no recorded renderer console errors. Existing Three/Rapier bundle-size warnings remain.
