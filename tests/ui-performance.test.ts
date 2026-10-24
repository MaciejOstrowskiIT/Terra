import { expect, it } from "vitest";
import { UIPerformance, uiPerformance } from "../src/profiling/UIPerformance";
import { PerformanceProfiler } from "../src/profiling/PerformanceProfiler";
import { PerformanceRecorder } from "../src/profiling/PerformanceRecorder";

it("records real wall durations, errors and bounded distributions only during a capture", () => {
  let clock = 0;
  const p = new UIPerformance(() => clock);
  p.record("ignored", 10);
  expect(p.snapshot().rows).toEqual([]);
  p.start();
  const value = p.measure("inventory", () => {
    clock += 3;
    return 42;
  });
  expect(value).toBe(42);
  expect(() =>
    p.measure("inventory", () => {
      clock += 5;
      throw new Error("failed");
    }),
  ).toThrow("failed");
  p.count("events", 2);
  expect(p.snapshot().rows[0]).toMatchObject({
    name: "inventory",
    calls: 2,
    totalMs: 8,
    meanMs: 4,
    p95Ms: 5,
    maxMs: 5,
  });
  p.stop();
  clock += 100;
  p.record("ignored", 10);
  expect(p.snapshot().elapsedMs).toBe(8);
  expect(p.snapshot().counters).toEqual({ events: 2 });
  p.start();
  for (let i = 0; i < 300; i++) p.record("bounded", i < 44 ? 1000 : 1);
  const row = p.snapshot().rows[0];
  expect(row.calls).toBe(300);
  expect(row.p95Ms).toBe(1);
  expect(row.maxMs).toBe(1000);
  for (let i = 0; i < 200; i++) {
    p.record(`row${i}`, 1);
    p.count(`counter${i}`);
  }
  expect(p.snapshot().rows).toHaveLength(96);
  expect(Object.keys(p.snapshot().counters)).toHaveLength(128);
});

it("preserves arguments, return values, receiver and cleanup of adapter instrumentation", () => {
  let clock = 0;
  const p = new UIPerformance(() => clock);
  const target = {
    base: 3,
    update(add: number) {
      clock += 2;
      return this.base + add;
    },
  };
  const original = target.update;
  const restore = p.instrument(target, "update", "adapter.update");
  expect(target.update(4)).toBe(7);
  expect(p.snapshot().rows).toHaveLength(0);
  p.start();
  expect(target.update(4)).toBe(7);
  expect(p.snapshot().rows[0].totalMs).toBe(2);
  restore();
  restore();
  expect(target.update).toBe(original);
  class Adapter {
    update() {
      return 1;
    }
  }
  const adapter = new Adapter();
  const restorePrototype = p.instrument(adapter, "update", "adapter.prototype");
  expect(Object.hasOwn(adapter, "update")).toBe(true);
  restorePrototype();
  expect(Object.hasOwn(adapter, "update")).toBe(false);
});

it("includes separate UI results in existing JSON exports without changing frame schema", () => {
  uiPerformance.start();
  try {
    uiPerformance.record("adapter.inventory.render", 2);
    uiPerformance.record("react.InventoryPresentation", 0.5);
    const p = new PerformanceProfiler();
    const exportData = JSON.parse(
      new PerformanceRecorder(p, () => ({ seed: "blank" })).json(),
    );
    expect(exportData.format).toBe("terra-performance");
    expect(
      exportData.ui.rows.map((row: { name: string }) => row.name),
    ).toContain("react.InventoryPresentation");
    expect(exportData.ui.rows).toHaveLength(2);
    expect(exportData.frames).toEqual([]);
  } finally {
    uiPerformance.stop();
    uiPerformance.clear();
  }
});
