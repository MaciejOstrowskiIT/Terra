# Shared world uniforms and render submission

## Scope

The current World renderer was measured after regional vegetation batching and
collision streaming. A fixed view contains 57 near chunks, 32 middle chunks,
82 horizon patches and 107 regional vegetation batches. The stationary view
submits 146 draws / 521,825 triangles at 1920×1080, DPR 1, seed `benek1`, position
`[-196,49,-833]`, looking toward `[250,0,-640]`. Render distance is 32 chunks,
detail distance 4, generator v2, water v5 and adaptive vegetation scaling is off.

The initial probe found no recurring geometry attribute upload in steady state.
It did find per-object node/binding updates, including duplicated LOD clocks,
fade limits, forest quality/distance settings and sky colors shared by water.

## Change

Those object-independent `UniformNode`s now use the public Three r180
`setGroup(renderGroup)` API. Their buffers can be shared by compatible draws and
updated once per render call. Transform/camera/object-dependent data continue to
use the renderer's existing path. `renderGroup` was chosen rather than a
once-per-animation-frame group so separate render calls can still receive fresh
values. Materials and shader effects retain their existing computations.

Significant files:

- `src/world/TerrainChunk.ts`: shared vegetation fade limits.
- `src/world/DistantTerrain.ts`: shared horizon fade clock.
- `src/world/DistantVegetation.ts`: shared forest clock, density and distance limits.
- `src/world/WaterSurfaceDetail.ts`: shared water-sky colors.
- `src/profiling/RendererDiagnostics.ts`: detailed-only uniform upload timing/count,
  separate from geometry attribute uploads.

There is no new scene traversal, library, renderer replacement or per-frame
allocation in this implementation. Streaming, frustum culling, mesh/instance
counts, simulation, authority and persistence formats are unchanged.

A broader weather-uniform grouping prototype exposed a pending-pipeline error
with asynchronous material preparation. That variant was rejected. Weather
uniforms retain their original object grouping; the automated check guards this
boundary. This work does not claim to solve that broader r180 interaction.

## Measurement procedure

Run a localhost Vite server and open:

```text
/scripts/render-submit-bench.html?ab=1
/scripts/render-submit-bench.html?ab=1&renderer=webgl
```

The A/B uses the same generated World, mesh objects, buffers, resolution and
camera path throughout. It changes only the selected uniforms' grouping, using
benchmark-specific material keys to rebuild the intended shader layout. Each
phase warms 64 submissions then measures 256 calls. Two uninstrumented
reference/shared pairs each include a stationary view and a ±0.6 radian camera
sweep. Four additional phases collect detailed method probes. Probe durations
are nested, include their own overhead, and must not be summed or compared
directly to uninstrumented submission cost. Their operation counts exclude warmup.

Work is driven by tasks instead of requestAnimationFrame, avoiding misleading
1 FPS readings in background tabs. GPU completion and task waits are outside CPU
timing. This is submission throughput of the actual World renderer, **not full
game FPS, total frame time or isolated GPU execution time**.

After timing, a fixed shader clock and 640×360 render target compare both layouts
pixel by pixel. Normal performance measurements retain the animated clocks.

## WebGPU result

Raw data: `render-submit-uniforms-webgpu.json`. Each figure below averages the two
uninstrumented phases with the same camera mode. Tests and builds had completed
before this final run.

| CPU submission | Object buffers | Shared render buffers |
| --- | ---: | ---: |
| Stationary mean | 1.045 ms | 0.890 ms |
| Camera sweep mean | 1.575 ms | 1.211 ms |
| Stationary uniform upload calls / submission | 42.05 | 17.05 |
| Camera sweep uniform upload calls / submission | 229.11 | 185.73 |

The upload counts come from the separate detailed phases, not from estimated
bytes or uninstrumented timing. There were zero recurring geometry attribute
upload calls in those detailed measurement windows. Draw and triangle counts
are identical between A/B phases: stationary 146 / 521,825; sweep mean
153.2421875 / 571,148.84375. The generated scene and meshes were reused.

The stationary mean CPU reduction is about 15% in this component test. Camera
sweep results are noisier: the first pair improves by about 5%, the second by
about 37%; the combined mean improves by about 23%. Do not interpret that
combined figure as a guaranteed improvement in whole-game FPS. Detailed probe
CPU timings also vary and are not the basis for the performance claim.

Pixel parity: zero differing channels out of 921,600, maximum difference zero,
at 640×360 with the fixed clock. Preparation failures and captured browser/GPU
errors were both zero in the final run.

The WebGL 2 fallback also completed (`render-submit-uniforms-webgl.json`), with
zero preparation failures, zero captured errors and exact pixel parity. That
run validates compatibility; it does not provide a WebGL before/after performance
claim or a benchmark on physical mobile hardware.

## Validation

543 tests passed, 3 skipped. Client production build and server TypeScript check
passed; the existing large-bundle warning remains. Focused coverage checks fade
value changes without shader recompilation, uniform group boundaries, and the
new diagnostic's values, paused-capture behavior and cleanup.
