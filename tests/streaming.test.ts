import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Scene, Vector3 } from "three/webgpu";
import { ChunkManager } from "../src/world/ChunkManager";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import {
  defaultConfig as worldDefaults,
  type ChunkRequest,
  type ChunkResponse,
} from "../src/world/types";
const defaultConfig = { ...worldDefaults, generatorVersion: 1 as const };

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: MessageEvent<ChunkResponse>) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  request: ChunkRequest | null = null;
  terminated = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(request: ChunkRequest): void {
    this.request = request;
  }
  terminate(): void {
    this.terminated = true;
  }
  complete(request = this.request!): void {
    const data = new TerrainGenerator(request.config).generateChunk(
      request.x,
      request.z,
    );
    this.onmessage?.(
      new MessageEvent<ChunkResponse>("message", {
        data: {
          id: request.id,
          epoch: request.epoch,
          x: request.x,
          z: request.z,
          data,
        },
      }),
    );
  }
}
describe("bounded world streaming", () => {
  let manager: ChunkManager;
  beforeEach(() => {
    FakeWorker.all = [];
    vi.stubGlobal("Worker", FakeWorker);
    vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
    manager = new ChunkManager(new Scene(), {
      ...defaultConfig,
      resolution: 4,
      vegetationDensity: 0,
      renderDistance: 2,
    });
  });
  afterEach(() => {
    manager.dispose();
    vi.unstubAllGlobals();
  });
  it("caps concurrency and starts at the nearest chunk", () => {
    manager.update(new Vector3());
    expect(FakeWorker.all).toHaveLength(2);
    expect(FakeWorker.all[0].request).toMatchObject({ x: 0, z: 0 });
    FakeWorker.all[0].complete();
    manager.update(new Vector3());
    expect(manager.chunks.has("0,0")).toBe(true);
  });
  it("pins player terrain while the debug camera explores elsewhere and emits removal lifecycle events", () => {
    const removed = vi.fn();
    manager.onRemoved = removed;
    manager.pinnedPosition = new Vector3();
    manager.update(new Vector3());
    FakeWorker.all[0].complete();
    manager.update(new Vector3());
    expect(manager.chunks.has("0,0")).toBe(true);
    manager.update(new Vector3(5000, 100, 5000));
    expect(manager.chunks.has("0,0")).toBe(true);
    expect(removed).not.toHaveBeenCalledWith("0,0");
    manager.pinnedPosition.set(5000, 0, 5000);
    manager.update(new Vector3(5000, 100, 5000));
    expect(manager.chunks.has("0,0")).toBe(false);
    expect(removed).toHaveBeenCalledWith("0,0");
  });
  it("rejects late results and bounds the queue during fast travel", () => {
    manager.update(new Vector3());
    for (let i = 0; i < 30; i++) manager.update(new Vector3(i * 2000, 100, 0));
    expect(manager.queued).toBeLessThanOrEqual(manager.targetCount + 2);
    FakeWorker.all[0].complete();
    expect(manager.chunks.has("0,0")).toBe(false);
  });
  it("unloads old chunks and rejects messages from an earlier generation", () => {
    manager.update(new Vector3());
    const oldWorker = FakeWorker.all[0],
      oldRequest = oldWorker.request!;
    oldWorker.complete();
    manager.update(new Vector3());
    const chunk = manager.chunks.get("0,0")!,
      dispose = vi.spyOn(chunk, "dispose");
    manager.update(new Vector3(-2000, 100, -2000));
    expect(dispose).toHaveBeenCalledOnce();
    manager.reset();
    manager.update(new Vector3());
    oldWorker.complete(oldRequest);
    expect(oldWorker.terminated).toBe(true);
    expect(manager.chunks.size).toBe(0);
  });
  it("attaches only one completed chunk per frame and discards queued obsolete data", () => {
    manager.update(new Vector3());
    FakeWorker.all[0].complete();
    FakeWorker.all[1].complete();
    expect(manager.chunks.size).toBe(0);
    manager.update(new Vector3());
    expect(manager.chunks.size).toBe(1);
    manager.update(new Vector3(5000, 100, 5000));
    expect(manager.chunks.size).toBe(0);
  });
  it("applies backpressure when the main thread has not consumed completed meshes", () => {
    manager.update(new Vector3());
    for (let i = 0; i < 3; i++)
      for (const worker of FakeWorker.all) {
        if (worker.request) worker.complete();
      }
    expect(manager.chunks.size).toBe(0);
    expect(manager.queued).toBeLessThanOrEqual(manager.targetCount);
  });
});
