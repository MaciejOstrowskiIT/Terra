# River containment regression

The reported world `ggagag`, chunk `6,4`, had a legacy river near `808 / 7 / 537`. At `808,541`, hydrology v2 placed water at **6.981 m**, with the bed at **5.472 m** and a neighbouring bank below the water. The 192 m drainage graph interpolated endpoint elevations across an unsampled depression. Clipping only by river width and positive depth produced an unsupported ribbon. Rapier correctly matched the ground; the water model was wrong.

## New worlds: hydrology v4

- A 48 m D8 lattice chooses strictly downhill routes on a conservative terrain envelope. Overlapping node footprints sample original terrain every 24 m, with a bounded shared cache.
- Curved channel profiles drive bed carving, banks, water elevation and current direction. Terrain is only lowered, never raised to carry water over a valley.
- Bounded catchment calculations retain long upstream paths, preventing downstream river gaps when contributions leave the five-edge flow window. Endpoints join the next reach or a terminal lake/ocean.
- Lakes are constrained to the finer drainage grid. River/lake bank containment is checked before creating a water volume.
- `RiverSurface` generates water on the same 2 m grid used by wet terrain and its Rapier trimesh, including distant terrain LODs. Generation stays in the existing workers.
- Macroregion climate/name lookups remain cheap. Full regional water descriptors are populated only when explicitly requested, such as the debug river-network overlay.

## Existing worlds

Saved hydrology v2/v3 terrain and cave/building positions are retained. `WaterContainment` checks both river banks or a lake rim. Unsupported reaches are suppressed in the water mesh **and** `waterLevel`/`WaterVolumeSystem`, so there is no invisible swimming or fishing volume. This is a compatibility repair; it cannot reconstruct a continuous missing channel without changing saved terrain. Some legacy reaches therefore become dry. A previously unused seed selects v4 automatically. No save reset or deletion is performed.

This remains a deterministic procedural drainage model, not a fluid solver. It does not simulate erosion over time, pressure, waterfalls or flood propagation. Conservative routing may cut deep narrow valleys on steep terrain.

## Regression checks

`tests/river-containment.test.ts` covers the exact legacy failure, unchanged v2/v3 heights, new-world metadata, carving without raised beds, original terrain above water, downstream continuity, bounded deterministic caches, actual water triangles against rendered/collider heightmap triangles, LOD/chunk seams and Rapier raycasts to the generated bed. Existing swimming, fishing and save tests continue to run.

In development, Settings → Water & fishing workshop → **Inspect world X / Z** and **Inspect coordinates** use normal safe spawning to inspect a reported location. **Inspect nearest water** approaches a loaded river bank. Generation displays the saved hydrology version. These controls do not alter the saved generator version.

Validation: **370 tests pass across 21 files**; strict TypeScript and the production build pass. Vite retains its existing large-bundle warning. Browser checks used an isolated origin and the `ggagag` seed around chunk `6,4`; WebGPU and WebGL 2 rendered the carved river with no console errors. These checks do not constitute a long-duration performance benchmark.

![Hydrology v4 river bank, WebGPU](river-containment-v4.png)
![Hydrology v4 river bank, WebGL 2](river-containment-webgl.png)
