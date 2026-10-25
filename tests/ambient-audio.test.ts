import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AmbientAudioSystem,
  ambientMix,
  type AmbientEnvironment,
} from "../src/weather/AmbientAudioSystem";
import type { AnimalAudio } from "../src/wildlife/AnimalAudio";

const environment: AmbientEnvironment = {
  forest: 1,
  water: 1,
  hour: 12,
  rain: 0,
  wind: 8,
  indoor: false,
  active: true,
};

function harness(unlocked = true) {
  const param = () => ({
    value: 0,
    setTargetAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });
  const makeNode = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    gain: param(),
    frequency: param(),
    Q: param(),
    pan: param(),
    onended: null,
  });
  const nodes: ReturnType<typeof makeNode>[] = [];
  function node() {
    const value = makeNode();
    nodes.push(value);
    return value;
  }
  const context = {
    currentTime: 0,
    sampleRate: 100,
    state: "running",
    createBuffer: vi.fn(() => ({
      getChannelData: () => new Float32Array(400),
    })),
    createBufferSource: vi.fn(node),
    createBiquadFilter: vi.fn(node),
    createGain: vi.fn(node),
    createOscillator: vi.fn(node),
    createStereoPanner: vi.fn(node),
    close: vi.fn(),
  };
  const audio = { audioContext: unlocked ? context : null, output: {} };
  const doc = { hidden: false, addEventListener: vi.fn() };
  vi.stubGlobal("document", doc);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
  const ambient = new AmbientAudioSystem(audio as unknown as AnimalAudio);
  return { ambient, audio, context, nodes, doc };
}

afterEach(() => vi.unstubAllGlobals());

describe("ambient PoC", () => {
  it("changes calls with daylight and suppresses them in storms and shelter", () => {
    const day = ambientMix(environment);
    const night = ambientMix({ ...environment, hour: 0 });
    expect(day.birds).toBe(1);
    expect(day.insects).toBe(0);
    expect(night.birds).toBe(0);
    expect(night.insects).toBe(1);
    expect(ambientMix({ ...environment, rain: 1 }).birds).toBeLessThan(
      day.birds * 0.2,
    );
    expect(ambientMix({ ...environment, indoor: true }).water).toBeLessThan(
      day.water * 0.2,
    );
    expect(
      Object.values(ambientMix({ ...environment, active: false })),
    ).toEqual([0, 0, 0, 0]);
  });
  it("does not allocate audio until the shared context is gesture-unlocked", () => {
    const h = harness(false);
    h.ambient.update(environment);
    expect(h.context.createBuffer).not.toHaveBeenCalled();
    h.audio.audioContext = h.context;
    h.ambient.update(environment);
    expect(h.context.createBufferSource).toHaveBeenCalledTimes(2);
    h.ambient.dispose();
  });
  it("reuses beds and bounds overlapping voices even over many updates", () => {
    const h = harness();
    for (let i = 0; i < 120; i++) {
      h.context.currentTime = i;
      h.ambient.update(environment);
    }
    expect(h.context.createBuffer).toHaveBeenCalledTimes(1);
    expect(h.context.createBufferSource).toHaveBeenCalledTimes(2);
    // Fake oscillators never end: the hard cap still stops scheduling.
    expect(h.context.createOscillator).toHaveBeenCalledTimes(2);
    h.ambient.dispose();
    for (const n of h.nodes) expect(n.disconnect).toHaveBeenCalledTimes(1);
    expect(h.context.close).not.toHaveBeenCalled();
  });
  it("fades out in hidden tabs and when disabled", () => {
    const h = harness();
    h.ambient.update(environment);
    h.doc.hidden = true;
    h.context.currentTime = 2;
    h.ambient.update(environment);
    const gain = h.nodes.find((n) => n.gain.setTargetAtTime.mock.calls.length)!;
    expect(gain.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 2, 0.15);
    h.doc.hidden = false;
    h.ambient.settings.enabled = false;
    h.context.currentTime = 4;
    h.ambient.update(environment);
    expect(h.context.createOscillator).toHaveBeenCalledTimes(1);
    h.ambient.dispose();
  });
});
