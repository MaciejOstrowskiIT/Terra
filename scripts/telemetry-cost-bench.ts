import { telemetryNumber } from "../src/profiling/TelemetryFormat";
import { TerrainPhysicsManager } from "../src/physics/TerrainPhysicsManager";
import { defaultConfig } from "../src/world/types";
import type { PhysicsWorld } from "../src/physics/PhysicsWorld";

const values = Array.from({ length: 800 }, (_, i) => (i * 173.17) % 10000);
let checksum = 0;
function formatBatch(cached: boolean) {
  const start = performance.now();
  for (let row = 0; row < values.length; row++) {
    const digits = row % 3;
    checksum += (
      cached
        ? telemetryNumber(values[row], digits)
        : values[row].toLocaleString("en", { maximumFractionDigits: digits })
    ).length;
  }
  return performance.now() - start;
}
// No entries: isolates repeated focus bookkeeping, not Rapier collision work.
const manager = new TerrainPhysicsManager({} as PhysicsWorld, defaultConfig);
const position = { x: -196, z: -833 };
function focusBatch(fast: boolean) {
  const start = performance.now();
  for (let i = 0; i < 100000; i++) {
    position.x = -196 + (i % 10) * 0.01;
    if (fast) manager.update(position);
    else manager.updateMany([position]);
  }
  return performance.now() - start;
}
for (let i = 0; i < 3; i++) {
  formatBatch(false);
  formatBatch(true);
  focusBatch(false);
  focusBatch(true);
}
const samples = Array.from({ length: 7 }, () => ({
  formatterBeforeMs: formatBatch(false),
  formatterAfterMs: formatBatch(true),
  focusBeforeMs: focusBatch(false),
  focusAfterMs: focusBatch(true),
}));
console.log(
  JSON.stringify(
    {
      note: "Node CPU microbenchmark; 800 telemetry values per refresh, 100000 same-chunk physics focus calls. Not game FPS or whole-panel timing.",
      node: process.version,
      samples,
      checksum,
    },
    null,
    2,
  ),
);
