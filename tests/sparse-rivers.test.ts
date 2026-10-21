import { expect, it } from "vitest";
import { MacroTerrain } from "../src/world/MacroTerrain";
import { RiverHydrology } from "../src/world/RiverHydrology";
import { defaultConfig } from "../src/world/types";

it.each(["ggagag", "xddd", "alpine-2408"])(
  "selects sparse complete rivers with downstream growth (%s)",
  (seed) => {
    const config = { ...defaultConfig, seed, waterVersion: 5 as const };
    const terrain = new MacroTerrain(config);
    const rivers = new RiverHydrology(terrain, config);
    const old = new RiverHydrology(terrain, { ...config, waterVersion: 4 });
    let before = 0,
      after = 0,
      sourceLength = 0,
      checked = 0;
    const widths: number[] = [];
    for (let z = -48; z < 48; z++)
      for (let x = -48; x < 48; x++) {
        if (old.feature(x, z).river) before++;
        const r = rivers.feature(x, z).river;
        if (!r) continue;
        after++;
        if (checked++ % 5 === 0) {
          const p = rivers.profile(r, r.ax, r.az);
          const q = rivers.profile(r, r.bx, r.bz);
          expect(q.width).toBeGreaterThanOrEqual(p.width - 1e-6);
          widths.push(p.width);
        }
        if (!rivers.isHeadwater(r)) continue;
        let current = r,
          length = 0,
          ended = false;
        for (let step = 0; step < 192; step++) {
          length += Math.hypot(
            current.bx - current.ax,
            current.bz - current.az,
          );
          if (current.ah <= config.seaLevel) {
            ended = true;
            break;
          }
          const next = rivers.feature(
            Math.round(current.bx / 48),
            Math.round(current.bz / 48),
          );
          if (!next.river) {
            expect(next.lake || current.bh <= config.seaLevel).toBeTruthy();
            ended = true;
            break;
          }
          expect(next.river.flow).toBeGreaterThanOrEqual(current.flow - 1e-6);
          current = next.river;
        }
        expect(ended).toBe(true);
        sourceLength = Math.max(sourceLength, length);
      }
    console.info(seed, {
      before,
      after,
      sourceLength,
      widths: [Math.min(...widths), Math.max(...widths)],
    });
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThan(before * 0.3);
    expect(sourceLength).toBeGreaterThan(480);
  },
  120_000,
);
