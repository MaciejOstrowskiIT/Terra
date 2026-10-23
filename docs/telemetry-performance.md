# Telemetry and collision-focus overhead

The existing user capture `terra-profile-1792747034141.json` reported
`profiler.ui` maximum 9.3 ms and p95 8.2 ms. This is historical evidence,
not a new measurement of the current complete game. Its simulation cost was
much lower than render submission, so reducing gameplay update rates was not
justified.

## Changes

- `TelemetryFormat.ts`: shared `Intl.NumberFormat` instances replace construction
  for every telemetry cell. Text, precision, grouping and missing values remain
  compatible.
- `PerformanceDevToolsUI.ts`: CPU table rows retain identity and update only
  changed text. Search, ordering and tab re-entry remain supported. Tabs which
  do not display CPU statistics no longer calculate every zone distribution.
- Timeline drawing is bounded by canvas width, retaining the worst interval
  in each pixel column. Clicking selects that worst frame. Raw recordings,
  exports and percentile calculations retain all frames.
- `TerrainPhysicsManager.update`: unchanged local chunk focus returns before
  allocating arrays, generating strings and sorting. Radius changes, negative
  coordinates, reset and transitioning from multiple focuses still reconcile.
  Server `updateMany` and collision activation/deactivation are unchanged.

## Measurements

Raw results: `telemetry-panel-bench.json` and `telemetry-cost-bench.json`.

Actual CPU-tab synchronous UI refresh in Chrome 155, 100 zones, 7,200 retained
frames, two alternating pairs, 32 refreshes per phase after 8 warmups:

| Phase | Mean ms | p95 ms |
| --- | ---: | ---: |
| Before, first | 14.64 | 16.10 |
| After, first | 1.46 | 2.50 |
| Before, second | 16.97 | 25.00 |
| After, second | 1.76 | 2.40 |

This uses actual profiler/UI code with synthetic telemetry and stable values.
It includes formatting and DOM updates, excludes deferred layout/paint and does
not include a running game or GPU rendering. It demonstrates panel overhead
reduction, **not an increase in gameplay FPS with the panel closed**.

Node 24 CPU microbenchmark, medians of 7 paired samples after warmup:

| Operation | Before ms | After ms |
| --- | ---: | ---: |
| Format 800 values | 12.320 | 0.311 |
| 100,000 unchanged collision-focus updates | 5.774 | 0.333 |

The collision measurement isolates bookkeeping without loaded entries or
Rapier work. Its per-frame saving is small; it is not a fix for collider creation
spikes. No render distance, object density, collision safety radius, AI frequency
or server authority changes were made.

## Reproduction and validation

Run `node --import tsx scripts/telemetry-cost-bench.ts` for the CPU benchmark.
For the browser A/B, create the temporary baseline using PowerShell:

```powershell
git show 696cbf9d592ee8afb197e8da087277dbf155fc4e:src/profiling/PerformanceDevToolsUI.ts | Set-Content -LiteralPath src/profiling/TelemetryLegacy.bench.ts -Encoding utf8
npm run dev -- --host 127.0.0.1 --port 5192 --strictPort
```

Open `/scripts/telemetry-panel-bench.html?baseline=1` on that server. Remove the
temporary `src/profiling/TelemetryLegacy.bench.ts` afterward. Without the query
parameter the benchmark measures only the current implementation.

Browser checks passed for stable CPU-row identity, search/filter restoration,
selecting a timeline spike and returning to the CPU tab. Automated coverage
checks formatting, bounded timeline bars without losing spikes, and collision
focus after radius changes, reset and multiple-player updates.

Validation: 532 tests passed, 3 skipped; client and server TypeScript checks
passed; production build passed with the existing large-bundle warning.
Initial sandboxed build/test attempts hit filesystem EPERM / localhost EACCES;
the successful runs used the normal host permissions. The temporary benchmark
server was bound to localhost only.

Next measurement should capture current gameplay with F10 closed and background
recording enabled, then inspect render submission and collision-creation spikes
on the same route. Historical captures cannot establish the new whole-game FPS.
