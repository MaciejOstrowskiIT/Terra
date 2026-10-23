# Shared river field refactor

Follow-up: [rocky springs and natural paths](river-springs-natural-paths.md) adds visible headwaters and more varied v5 bends/widths using this same shared field.

This repairs current hydrology **v5** worlds in place. Reload the game; a new seed, save reset or hydrology v6 is not required. The reported reproduction is seed `xddd`, viewpoint approximately `681 / 53 / 80`, beside the tributary through `720,144 → 672,96 → 624,48`.

## Causes and changes

- The former 3×3 lookup around `floor(position / 48)` omitted incoming reaches just beyond the positive cell boundary. Bed heights and water ownership jumped at 48 m borders. `RiverChannelField` indexes the full bounds of reaches, bends, endpoint caps, banks and lakes. Its bounded neighborhood cache contains geometry intersecting each cell, independent of loading order.
- Lateral distance and vertical clearance were mixed into one shoreline value. Interpolating that value narrowed shallow diagonal streams or removed their water while leaving a sandy channel. Distance now describes the footprint; terrain clearance is a separate clipping constraint. Wet tributaries take priority over dry banks, while terrain carving unions all participating channels and lakes independently of water ownership.
- `WaterField` is the shared world-aligned 2 m vertex field for water mesh generation, rendered/collision bed vertices, swimming depth/current queries and biome water context. Queries interpolate the exact same diagonal and Float32 heights as terrain/water triangles. There is no separate analytical swimming plane above an absent rendered surface.
- Modern channels no longer pass through the legacy post-carving bank filter, which could discard water independently of the generated bed. Water clips to its footprint and actual triangulated bed. The conservative downhill drainage graph and carve-only terrain policy remain.
- Channel chunks retain 2 m terrain detail at every LOD, including sea-level-only mouths whose water is supplied by the existing ocean plane. Otherwise, a coarse terrain ridge could cover the end of a river. Tiny endpoint roundoff is normalized to sea level.
- The conservative drainage field sometimes reaches sea level while its node is still on dry land. Those nodes formerly ended in blind pools, rather than reaching the sea. A deterministic coastal continuation now connects the terminal node to an actual below-sea-level terrain sample within its drainage footprint. Water remains level at the outlet; matching bed geometry/collision continues to the real coast. This was visible in the reported `xddd` area and was caught during browser inspection after the first part of the refactor.

The field retains at most 256 blocks of 8×8 vertices. A cold gameplay query samples just three vertices, rather than generating a chunk. Workers reuse these vertices when building terrain and water. Mesh creation remains in the existing terrain workers, with the existing shared WebGPU/WebGL-compatible materials.

## Compatibility and limits

World seeds, saved generation parameters, river/lake IDs, resource identities, inventories and building records are retained. The surface outside river/lake support is unchanged. Existing v5 channels can receive local bed/bank corrections where a neighboring reach was previously omitted; this is a generator bug fix, not a migration of the entire surface. Older v2/v3/v4 hydrology keeps its frozen terrain/containment path to avoid moving existing bases. Unsupported water in those legacy worlds is not automatically converted into new channels.

The generator still uses a stylized 2 m heightmap and deterministic drainage, not fluid simulation. Conservative drainage can still carve deep, steep banks on strong coastal slopes; this change repairs water continuity rather than introducing erosion-based valley shapes. Small shallow shore areas follow the actual triangulated bed, rather than an ideal continuous curve. Dedicated waterfalls and erosion simulation are not included. Cave entrance clipping remains an additional local surface operation.

## Validation

Strict TypeScript and production build pass. **35 targeted river/underwater regressions pass**, including the new 12 refactor checks: incoming-cell border continuity on three seeds, actual water triangles along the reported `xddd` tributary and downstream route, coastal continuations reaching actual open water, fractional shoreline swimming/mesh/collision agreement, sea-level mouth detail, chunk-edge agreement, generation-order independence and bounded lazy caching.

A broader water/fishing run passed 67/68 checks. Its unrelated existing fishing test expects bait, line and rod wear to be spent on casting; the current `FishingService` explicitly validates equipment without consuming it on cast. Fishing behavior and that test were not changed by this river refactor. Vite still reports its existing large-bundle warning.

Modified implementation: `src/world/RiverChannelField.ts`, `WaterField.ts`, `DrainageTerrain.ts`, `RegionalHydrology.ts`, `RiverHydrology.ts`, `RiverSurface.ts`, `ContinentalGenerator.ts`, `ContinentalBiomes.ts`. Regression coverage: `tests/river-refactor.test.ts`.

WebGPU inspection near the reported `xddd` coordinates confirmed that the former rounded blind ends now continue toward the actual coast. The short stationary inspection showed about 240 FPS with no captured console errors; this is not a sustained movement benchmark. The existing first-use/streaming stalls are not claimed to be fixed by this change.

![The xddd tributaries continue beyond their former blind coastal endpoints](river-field-refactor-xddd.png)
