import { describe, expect, it } from "vitest";
import {
  StartupReadiness,
  type StartupProgress,
} from "../src/core/StartupReadiness";

const complete = (): StartupProgress => ({
  ground: true,
  terrain: { loaded: 9, total: 9 },
  landscape: { loaded: 4, total: 4 },
  pending: 0,
});
function frames(
  gate: StartupReadiness,
  progress = complete(),
  count = 16,
  ms = 16,
  gpu = true,
) {
  for (let i = 0; i < count; i++) gate.observe(progress, ms, ms / 2, gpu);
  return gate.ready;
}
describe("world entry readiness", () => {
  it("never unlocks because time has passed with unfinished work", () => {
    const p = complete();
    p.pending = 1;
    expect(frames(new StartupReadiness(), p, 500, 1000)).toBe(false);
  });
  it.each(["ground", "terrain", "landscape", "pending", "gpu"])(
    "waits for %s",
    (missing) => {
      const p = complete();
      if (missing === "ground") p.ground = false;
      if (missing === "terrain") p.terrain.loaded--;
      if (missing === "landscape") p.landscape.loaded--;
      if (missing === "pending") p.pending++;
      expect(frames(new StartupReadiness(), p, 32, 16, missing !== "gpu")).toBe(
        false,
      );
    },
  );
  it("does not treat empty startup targets as a ready world", () => {
    const p = complete();
    p.terrain = { loaded: 0, total: 0 };
    expect(frames(new StartupReadiness(), p)).toBe(false);
  });
  it("requires completed stable renders after loading and resets on new work", () => {
    const gate = new StartupReadiness();
    expect(frames(gate, complete(), 15)).toBe(false);
    const pending = complete();
    pending.pending++;
    gate.observe(pending, 16, 4, true);
    expect(gate.stableFrames).toBe(0);
    expect(frames(gate)).toBe(true);
  });
  it("rechecks stability after a long frame or expensive render", () => {
    const gate = new StartupReadiness();
    frames(gate, complete(), 15);
    gate.observe(complete(), 250, 120, true);
    expect(gate.stableFrames).toBe(0);
    expect(frames(gate, complete(), 15)).toBe(false);
    expect(frames(gate, complete(), 1)).toBe(true);
  });
  it("supports stable slower devices without a mandatory FPS target", () => {
    expect(frames(new StartupReadiness(), complete(), 16, 45)).toBe(true);
  });
  it("resets for another world and does no further stability work after entry", () => {
    const gate = new StartupReadiness();
    frames(gate);
    expect(
      gate.observe({ ...complete(), ground: false }, 1000, 1000, false),
    ).toBe(true);
    gate.reset();
    expect(gate.ready).toBe(false);
    expect(gate.stableFrames).toBe(0);
    expect(frames(gate, complete(), 15)).toBe(false);
  });
});
