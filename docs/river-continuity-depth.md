# River continuity and varied depth

**Follow-up:** remaining v5 gaps are addressed by the [shared river field refactor](river-field-refactor.md), including missing incoming-cell neighbors, separate shoreline/clearance fields and matching mesh/swimming interpolation. The validation below records the earlier implementation, not proof that all later reported gaps were resolved.

## Why rivers were interrupted

The v4 bank check read the already-carved terrain at both river banks. At tributary joins, a neighbouring channel cut through one of those banks, which incorrectly marked the whole reach as uncontained. Across three seeds (`ggagag`, `alpine-2408`, `river-v3-tests`), this rejected 135 of 9,638 sampled river-center positions.

Carve-only hydrology v4/v5 now validates the **natural terrain** supporting a bank. Intersections with another carved channel no longer remove water. Natural ground below the proposed water level is still rejected. Legacy v2/v3 terrain keeps the stricter legacy containment rule.

`RiverSurface` now clips the shore, terrain clearance and sea level as separate half-spaces. Interpolating their minimum previously erased valid wet interiors when each corner failed a different constraint. Mouths now reach exactly sea level, with the global ocean plane owning wholly sea-level faces. Degenerate triangles are discarded.

These rendering/volume fixes also apply to existing v4 saves without changing their generated terrain heights.

## Hydrology v5 bed profiles

New worlds record `generation.waterVersion: 5`. Existing v2/v3/v4 saves retain their terrain version; use a previously unused seed for the new bed shapes.

- Node-derived depth endpoints agree at confluences and between adjoining reaches.
- Depth depends on seed, width, drainage contribution and slope.
- Smooth longitudinal pool/riffle patterns produce shallow crossings and deeper holes within a single reach. Nominal depths are bounded to **0.35–7 m × `depthScale`**.
- Bends have deeper outer channels and shallower inner gravel bars. Small world-space gravel variation fades at banks; lateral variation can make actual local depths differ from the nominal center profile.
- Default minimum effective width is 4.5 m, bounded by configured width limits, to support shallow reaches on the existing 2 m terrain/collision grid.
- Only genuinely submerged channel sections participate in surface selection, so a lower outgoing branch's dry fringe cannot erase a shallow incoming stream.
- River shapes are weakly cached per drainage edge. Mesh work stays in the existing terrain workers; there are no new reflection or postprocessing passes.

Generated bed heights drive terrain, Rapier trimeshes, `WaterVolumeSystem` and water material depth attributes. There is no separate cosmetic depth value.

Relevant files: `RiverHydrology.ts`, `RiverBed.ts`, `RiverSurface.ts`, `WaterContainment.ts`, `ContinentalGenerator.ts`, `GenerationMetadata.ts` and `types.ts` under `src/world/`.

## Validation

**384 tests pass across 23 files; strict TypeScript and production build pass.** The existing Vite large-bundle warning remains.

`tests/river-continuity-depth.test.ts` checks 9,638 center positions per version in v4 and v5, real triangle coverage at formerly broken tributary joins, finite multi-constraint clipping, exact ocean outlets, varied depths, matching endpoints, asymmetric actual beds and save-version isolation. `tests/river-containment.test.ts` also checks real rendered terrain and Rapier collisions for v4 and v5.

WebGPU browser inspection used a fresh origin with `ggagag` saved as hydrology v5. The formerly interrupted tributary join around `-576,-624` rendered continuously; swimming and the underwater depth presentation also worked. This was a functional check, not a sustained performance benchmark. Initial streaming/first-use stalls remain outside these continuity fixes.

![Underwater exploration in the v5 river profile](river-continuity-v5.png)

This is deterministic procedural river generation. Full fluid pressure, flood simulation and dedicated waterfall meshes remain outside the implementation. Existing v4 worlds receive continuity fixes but keep their original uniform-style bed profiles to preserve placed structures.
