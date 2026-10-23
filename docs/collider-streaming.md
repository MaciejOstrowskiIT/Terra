# Budgeted client terrain collision

## Evidence and implementation

The baseline uses real Rapier colliders and 15 generated chunks from seed
`alpine-asasd`, generator v2, resolution 64. Terrain generation is outside the
timed region. Initial 3×3 activation and two subsequent chunk crossings caused
4–10 ms single-add calls and 7.6–12.8 ms single-update calls in the original
implementation (`collider-streaming-before.json`).

`TerrainPhysicsManager` now accepts an optional fourth constructor argument,
`{ activationBudgetMs: 1 }`. Only the single-player engine and multiplayer
presentation client opt in. The authoritative server retains synchronous
`add`/`updateMany` behavior and the union of all players' collision neighborhoods.

New client chunks enqueue activation. `update` processes nearby work first,
including when the player stays in the same chunk, with a soft time budget and
at most 256 generator advances per call. Geometry partitioning, terrain creation,
river-source collision and individual resource creation all yield between units.
Meshes with at most 1,024 triangles retain one terrain collider. Larger meshes
are split spatially into up to sixteen trimeshes; no triangles are simplified,
moved, duplicated or added. This also handles actual cave entrance cuts.

The existing `hasSupport` gate now reports a chunk ready only after all its
terrain, spring and resource colliders exist. Walking, swimming, wildlife
navigation and spawn logic already use that gate. A player reaching unready
ground waits; the system does not permit traversing missing tree/rock collision.
Unloading or moving the focus cancels work and removes partial colliders.
Harvested IDs are checked when their collider would be created. Ready surface
replacements remain synchronous to preserve collision at the player immediately
after a cave surface edit. Generator/save versions and resource IDs are unchanged.

## Measurements

The reproducible script is `scripts/collider-streaming-bench.ts`:

```powershell
node --import tsx scripts/collider-streaming-bench.ts
node --import tsx scripts/collider-streaming-bench.ts --staged
```

Five measured rounds per phase after discarding a warmup round. The final
synchronous reference uses the same current code with client budgeting disabled.
Raw results are `collider-streaming-reference.json` and
`collider-streaming-after.json`.

| Metric | Synchronous reference | Budgeted client |
| --- | ---: | ---: |
| Median of maximum per-update durations | 10.00 ms | 1.59 ms |
| Worst observed update | 13.78 ms | 5.31 ms |
| Maximum per-add duration range | 4.39–5.18 ms | 0.012–0.039 ms |
| Steady idle player + physics mean range | 0.037–0.074 ms | 0.043–0.086 ms |
| Initial collision objects | 145 | 280 |
| Final collision objects | 9 | 144 |

Resource collider counts match; additional objects are the partitioned terrain.
The final resting player Y is identical in all reference and budgeted rounds.
The steady physics metric includes the real character controller and Rapier step,
120 samples after 60 warmup ticks at a terrain partition intersection. This is a
small isolated workload, not a representative busy base or a full-game FPS test.

A 2×2 partition prototype (`collider-streaming-2x2.json`) reduced collider count
but its observed update maxima were 2.54–3.56 ms. The retained 4×4 arrangement
favored smaller indivisible BVH builds. It increases broadphase objects and
temporarily allocates local partition buffers; it does not guarantee a lower
total loading cost. In the final runs, median total add/update CPU work was
approximately 51.7 ms synchronous versus 53.5 ms budgeted, spread over 46–66
updates rather than three large update calls.

These are CPU microbenchmarks. They exclude rendering, streaming workers,
network latency and GPU uploads. No new whole-game FPS claim is made.

## Diagnostics and limits

F10's timing tables / JSON reports include `terrain.colliders.streaming` and:

- `terrain.colliders.queued`
- `terrain.colliders.sliceMs`
- `terrain.colliders.createdThisFrame`
- `terrain.colliders.completed`

The combined profiler queue also includes incomplete collision jobs, so A/B
measurements wait for this work to settle.

The budget is **soft**: a native Rapier call, allocation/GC, synchronous ready
surface replacement, or unloading a collision neighborhood cannot be interrupted.
The observed 5.31 ms outlier is retained in the report. River-source rock meshes
are still single colliders. Teleporting or outrunning streaming may briefly pause
local traversal until required collision is ready. Server authority and tick rate
are unchanged. Larger render/simulation settings still cost more memory and CPU.

## Validation

- 540 automated tests passed; 3 skipped.
- Production client build and server TypeScript check passed; existing large
  bundle warning remains.
- New checks cover exact oriented triangle preservation with an opening, partial
  support rejection and safe player waiting, stationary queue completion,
  cancellation/unload/reset, harvested IDs, immediate ready-surface replacement,
  real capsule traversal over tile seams in both directions on a slope, and
  synchronous multi-player collision neighborhoods.
- Real rocky-mound and hillside entrance capsule tests run in both synchronous
  and budgeted modes, walking in and out successfully.
