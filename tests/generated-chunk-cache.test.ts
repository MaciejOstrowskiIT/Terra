import "fake-indexeddb/auto";
import { describe, expect, it, vi, afterEach } from "vitest";
import {
  GeneratedChunkCache,
  generatedChunkKey,
} from "../src/world/GeneratedChunkCache";
import {
  defaultConfig,
  type ChunkRequest,
  type ChunkData,
} from "../src/world/types";
let next = 0;
const fixture = (): ChunkData => ({
  positions: new Float32Array([0, 1, 0, 1, 1, 0, 0, 1, 1]),
  normals: new Float32Array(9).fill(1),
  colors: new Float32Array(9),
  indices: new Uint32Array([0, 1, 2]),
  details: [],
});
const job = (): ChunkRequest => ({
  id: 1,
  epoch: 1,
  x: -1,
  z: 2,
  config: { ...defaultConfig },
  detailLevel: "near",
});
const cache = (limit = 192) =>
  new GeneratedChunkCache(`terrain-cache-test-${next++}`, 1024 * 1024, limit);
afterEach(() => vi.unstubAllGlobals());
describe("generated terrain cache", () => {
  it("isolates seeds, generator versions, coordinates, generation parameters and LOD", () => {
    const base = job(),
      key = generatedChunkKey(base);
    expect(generatedChunkKey(base, "horizon")).not.toBe(key);
    for (const change of [
      { x: 0 },
      { z: 0 },
      { detailLevel: "far" as const },
      { segments: 16 },
      { config: { ...base.config, seed: "other" } },
      { config: { ...base.config, generatorVersion: 1 as const } },
      { config: { ...base.config, vegetationDensity: 2 } },
      { config: { ...base.config, waterVersion: 3 as const } },
    ])
      expect(generatedChunkKey({ ...base, ...change })).not.toBe(key);
    expect(
      generatedChunkKey({
        ...base,
        id: 200,
        epoch: 10,
        config: { ...base.config, renderDistance: 64, wireframe: true },
      }),
    ).toBe(key);
  });
  it("restores typed data without sharing mutable buffers or mutations with the game", async () => {
    const c = cache(),
      data = fixture();
    const saved = c.write("a", data);
    data.positions.fill(99);
    data.details.push({
      kind: "rock",
      x: 0,
      y: 0,
      z: 0,
      scale: 1,
      rotation: 0,
      tint: 0,
    });
    await saved;
    const result = await c.read("a");
    expect(result?.positions[0]).toBe(0);
    expect(result?.details).toHaveLength(0);
    result!.positions.fill(12);
    expect((await c.read("a"))?.positions[0]).toBe(0);
  });
  it("keeps eviction/accounting atomic across independent workers and replacements", async () => {
    const name = `terrain-workers-${next++}`,
      a = new GeneratedChunkCache(name, 1024 * 1024, 2),
      b = new GeneratedChunkCache(name, 1024 * 1024, 2);
    await Promise.all([a.write("a", fixture()), b.write("b", fixture())]);
    await a.write("b", fixture());
    await b.write("c", fixture());
    expect(await a.read("c")).not.toBeNull();
    const rows = await Promise.all([a.read("a"), a.read("b"), a.read("c")]);
    expect(rows.filter(Boolean)).toHaveLength(2);
  });
  it("rejects oversized entries and degrades to generation when storage is unavailable", async () => {
    const c = new GeneratedChunkCache(`tiny-${next++}`, 1);
    await c.write("a", fixture());
    expect(await c.read("a")).toBeNull();
    vi.stubGlobal("indexedDB", undefined);
    const absent = cache();
    await absent.write("a", fixture());
    expect(await absent.read("a")).toBeNull();
  });
  it("stores buffers before worker transfer detaches them", async () => {
    const c = cache(),
      data = fixture(),
      pending = c.write("transfer", data);
    structuredClone(data, {
      transfer: [
        data.positions.buffer,
        data.normals.buffer,
        data.colors.buffer,
        data.indices.buffer,
      ],
    });
    await pending;
    expect((await c.read("transfer"))?.positions).toHaveLength(9);
  });
});
