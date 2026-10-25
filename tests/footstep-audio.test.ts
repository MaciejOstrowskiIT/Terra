import { describe, expect, it } from "vitest";
import { FootstepCadence, footstepSurface } from "../src/player/FootstepAudio";
import type { BiomeSample } from "../src/world/WorldGenerator";

const biome: BiomeSample = {
  name: "Grasslands",
  forest: 0.4,
  snow: 0,
  color: [0, 1, 0],
};

describe("footstep presentation", () => {
  it("uses material, water and cave overrides before the surface biome", () => {
    expect(footstepSurface(biome, false, false, false)).toBe("grass");
    expect(
      footstepSurface({ ...biome, name: "Desert" }, false, false, false),
    ).toBe("sand");
    expect(
      footstepSurface({ ...biome, name: "Beaches" }, false, false, false),
    ).toBe("sand");
    expect(
      footstepSurface({ ...biome, name: "Mountains" }, false, false, false),
    ).toBe("stone");
    expect(footstepSurface({ ...biome, snow: 0.8 }, false, false, false)).toBe(
      "snow",
    );
    expect(footstepSurface(biome, true, false, false)).toBe("stone");
    expect(footstepSurface({ ...biome, snow: 1 }, true, true, false)).toBe(
      "wood",
    );
    expect(footstepSurface(biome, false, true, true)).toBe("water");
  });
  function walk(fps: number, speed: number, crouch = false, sprint = false) {
    const cadence = new FootstepCadence();
    let steps = 0;
    for (let i = 0; i <= fps * 10; i++)
      if (cadence.update(1 / fps, (i / fps) * speed, 0, true, crouch, sprint))
        steps++;
    return steps;
  }
  it("keeps cadence consistent across render frame rates", () => {
    expect(Math.abs(walk(30, 4.5) - walk(144, 4.5))).toBeLessThanOrEqual(1);
    expect(walk(60, 7.5, false, true)).toBeGreaterThan(walk(60, 4.5));
    expect(walk(60, 2.2, true)).toBeLessThan(walk(60, 4.5));
  });
  it("never plays at a wall, in the air or after a teleport or pause", () => {
    const cadence = new FootstepCadence();
    for (let i = 0; i < 100; i++)
      expect(cadence.update(1 / 60, 0, 0, true, false, false)).toBe(false);
    expect(cadence.update(1 / 60, 100, 0, true, false, false)).toBe(false);
    expect(cadence.update(1 / 60, 101, 0, false, false, false)).toBe(false);
    expect(cadence.update(1, 102, 0, true, false, false)).toBe(false);
    expect(cadence.update(1 / 60, 102.1, 0, true, false, false)).toBe(false);
  });
});
