import { describe, expect, it } from "vitest";
import { telemetryNumber } from "../src/profiling/TelemetryFormat";
import { PerformanceDevToolsUI } from "../src/profiling/PerformanceDevToolsUI";
import type { FrameSample } from "../src/profiling/PerformanceProfiler";

describe("bounded telemetry presentation", () => {
  it("preserves formatted values, rounding, grouping and missing metrics", () => {
    for (const value of [0, -0, -19.997, 1000000.56, NaN, Infinity])
      for (const digits of [0, 1, 2])
        expect(telemetryNumber(value, digits)).toBe(
          value.toLocaleString("en", { maximumFractionDigits: digits }),
        );
    expect(telemetryNumber(null)).toBe("N/A");
    expect(telemetryNumber(undefined)).toBe("N/A");
  });
  it("bounds canvas bars by resolution while retaining spikes and selected frames", () => {
    const bars: { color: string; args: number[] }[] = [];
    const context = {
      fillStyle: "",
      strokeStyle: "",
      font: "",
      clearRect() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
      fillText() {},
      fillRect(...args: number[]) {
        bars.push({ color: this.fillStyle, args });
      },
    };
    // Exercise the actual chart renderer without constructing the browser UI.
    const ui = Object.create(PerformanceDevToolsUI.prototype) as {
      canvas: {
        width: number;
        height: number;
        getContext: () => typeof context;
      };
      selectedFrame: number | null;
      chartFrames: FrameSample[];
      drawChart: (frames: FrameSample[]) => void;
    };
    ui.canvas = { width: 1200, height: 150, getContext: () => context };
    ui.selectedFrame = 41;
    const frames = Array.from(
      { length: 7200 },
      (_, id) => ({ id, interval: id === 41 ? 100 : 4 }) as FrameSample,
    );
    ui.drawChart(frames);
    expect(bars).toHaveLength(1201); // background + one bar per pixel
    const spike = bars[7]; // frames 36–41 occupy column 6
    expect(spike.color).toBe("#c8ecff");
    expect(spike.args[3]).toBe(126);
    expect(ui.chartFrames).toBe(frames); // capture remains full resolution
    bars.length = 0;
    ui.selectedFrame = null;
    ui.drawChart(frames.slice(0, 10));
    expect(bars).toHaveLength(11);
    bars.length = 0;
    ui.drawChart([]);
    expect(bars).toHaveLength(1);
  });
});
