# Performance check — 18 October 2026

Strong movement stutter was not reproduced on `alpine-2408` with the current defaults. The largest measured frame intervals occurred during fast terrain streaming. No measured window contained a frame longer than 50 ms. This is a local browser measurement, not a guarantee for other devices or resolutions.

| Scenario                                    | Average FPS | P95 frame interval | Longest frame |
| ------------------------------------------- | ----------: | -----------------: | ------------: |
| Production WebGPU, idle                     |         234 |             4.3 ms |       16.7 ms |
| Production WebGPU, walking                  |         234 |             4.4 ms |       16.7 ms |
| Production WebGPU, sprinting                |     233–236 |             4.3 ms |       12.6 ms |
| Production WebGPU, fast streaming           |     183–228 |         4.3–8.5 ms |       33.4 ms |
| Production WebGPU, tree hits/fall/save      |         238 |             4.3 ms |        8.4 ms |
| Production WebGPU, rock hits/fragments/save |         232 |             4.3 ms |       20.9 ms |
| Production WebGL 2, walking                 |         232 |             4.3 ms |       20.9 ms |
| Production WebGL 2, fast streaming          |     207–230 |         4.3–8.4 ms |       37.5 ms |
| Development WebGPU, walking/sprinting       |     238–240 |             4.3 ms |       16.6 ms |

## Conditions and method

- Production build served through Vite preview on port 4173, viewport 1280 × 720. Current development app tested on port 5173, viewport 781 × 672. Different viewport sizes mean the production/development numbers are not a controlled overhead comparison.
- Defaults: chunk size 128, terrain resolution 64, render distance 5, vegetation density 1, antialiasing enabled. Pixel ratio follows the renderer's existing device-ratio cap of 1.7.
- Existing `FrameMetrics` diagnostics measure uncapped wall-clock animation-frame intervals, not the capped physics delta. Each active scenario resets samples by exiting and re-entering the world, then holds input for four seconds. The HUD publishes at 250 ms intervals; final snapshots may omit the last fraction of a second.
- The 1200-frame rolling limit was not reached in the recorded windows (746–1093 samples). FPS is the average across each recorded window. Ranges represent separate windows, not instantaneous minimum/maximum FPS.
- Three consecutive four-second high-speed flight windows per backend covered approximately 1.7 km, loading and evicting chunks. Loaded chunks remained bounded at 89–98, including the pinned player neighborhood. Walking also crossed a chunk boundary and changed active collider count.
- Tree and rock tests included repeated hits, depletion, pooled effects, resource rewards and successful IndexedDB save. These used port 4173's separate origin storage; the user's port 5173 save remained untouched.
- No warning/error console entries were observed in the production backend checks.

## Assessment and limits

Normal movement and gathering stayed well below the 16.7 ms frame budget for 60 FPS at P95. Fast streaming produced occasional 25–38 ms frames, which can still be visible as uneven motion despite high average FPS. That is the first scenario to profile further if stronger stutter is reported.

The source review confirmed instancing, two terrain workers, bounded pending results, one attached chunk per frame, nearby collision activation and bounded harvest effects. No gameplay implementation changes were made during this audit.

This check excludes cold startup, native Pointer Lock mouse-look, long-session memory growth and GPU timestamp profiling. Native Pointer Lock is refused by browser automation, so a direct manual look-around check remains necessary to evaluate that input path. No RAM/VRAM leak conclusion is implied by bounded chunk counts.

Raw measurements: [performance-2026-10-18.json](performance-2026-10-18.json).
