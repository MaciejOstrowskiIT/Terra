import { describe, expect, it } from "vitest";
import { StreamingBudget } from "../src/core/StreamingBudget";
describe("shared client streaming budget", () => {
  it("charges stages against one limit, independently of unrelated gameplay", () => {
    let now = 0;
    const b = new StreamingBudget(3, () => now);
    b.beginFrame();
    now = 1;
    b.charge(0);
    expect(b.remainingMs).toBe(2);
    now = 20;
    expect(b.deadline(10)).toBe(22);
    now = 22;
    b.charge(20);
    expect(b.remainingMs).toBe(0);
    expect(b.permit("preparation")).toBe(false);
    // Urgent collision or an indivisible operation may overrun, never lie about cost.
    now = 23;
    b.charge(22);
    expect(b.stats.overrunMs).toBe(1);
    b.beginFrame();
    expect(b.remainingMs).toBe(3);
    expect(b.stats.deferred).toBe(0);
  });
  it("bounds optional-stage starvation without granting every exhausted frame", () => {
    let now = 0;
    const b = new StreamingBudget(1, () => now);
    b.beginFrame();
    expect(b.permit("horizon")).toBe(true);
    for (let i = 0; i < 7; i++) {
      b.beginFrame();
      const start = now;
      now++;
      b.charge(start);
      expect(b.permit("horizon")).toBe(false);
    }
    b.beginFrame();
    const start = now;
    now++;
    b.charge(start);
    expect(b.permit("horizon")).toBe(true);
  });
  it("rejects invalid limits", () => {
    for (const limit of [-1, NaN, Infinity])
      expect(() => new StreamingBudget(limit)).toThrow();
  });
  it("restores the gameplay budget immediately after a readiness loader releases it", () => {
    const budget = new StreamingBudget(3);
    budget.loading = true;
    expect(budget.remainingMs).toBe(8);
    budget.loading = false;
    expect(budget.remainingMs).toBe(3);
  });
});
