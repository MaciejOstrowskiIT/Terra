import { describe, expect, it } from "vitest";
import { StartupView } from "../src/world/StartupView";
describe("first-view streaming priorities", () => {
  it("always includes solid-ground neighbors behind the camera", () => {
    const view = new StartupView(128, 512);
    view.x = 20;
    view.z = 30;
    for (let z = -1; z <= 1; z++)
      for (let x = -1; x <= 1; x++) expect(view.contains(x, z)).toBe(true);
    expect(view.priority(0, 1, true)).toBeLessThan(view.priority(0, -3, true));
  });
  it("prioritizes the visible landscape over unseen background detail", () => {
    const view = new StartupView(128, 512);
    expect(view.contains(0, -3)).toBe(true);
    expect(view.contains(0, 3)).toBe(false);
    expect(view.priority(0, -3, false)).toBeLessThan(view.priority(0, 3, true));
    view.forwardZ = 1;
    expect(view.contains(0, 3)).toBe(true);
    expect(view.contains(0, -3)).toBe(false);
  });
  it("handles negative coordinates, wide footprints and remote simulation settings", () => {
    const view = new StartupView(128, 512, 2);
    view.x = -255;
    view.z = -128;
    expect(view.contains(-4, 1)).toBe(true);
    expect(view.contains(100, 100)).toBe(false);
    expect(view.contains(-4, -4, 2)).toBe(true);
  });
});
