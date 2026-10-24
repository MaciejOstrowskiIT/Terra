import { afterEach, describe, expect, it, vi } from "vitest";
import { Vector3, type WebGPURenderer } from "three/webgpu";
import { WorldLoadingScreen } from "../src/ui/WorldLoadingScreen";
import type { World } from "../src/world/World";
import type { RenderPreparation } from "../src/core/RenderPreparation";

function fixture(fence = () => Promise.resolve()) {
  const classes = new Set<string>();
  const classList = {
    add: (...names: string[]) => names.forEach((n) => classes.add(n)),
    remove: (...names: string[]) => names.forEach((n) => classes.delete(n)),
  };
  const title = { textContent: "" },
    detail = { textContent: "" };
  const root = {
    dataset: {} as Record<string, string>,
    classList,
    setAttribute: vi.fn(),
    querySelector: (s: string) => (s === "h2" ? title : detail),
  };
  vi.stubGlobal("document", {
    body: { classList },
    getElementById: () => root,
  });
  const world = {
    chunks: {
      startupProgress: { loaded: 9, total: 9 },
      queued: 0,
      morphing: 0,
      lastError: "",
      get startupPending() {
        return this.morphing;
      },
      isStartupMesh: () => true,
    },
    distant: { startupProgress: () => ({ loaded: 4, total: 4 }), queued: 50 },
  };
  const prep = { pending: 0, pendingFor: () => prep.pending };
  const renderer = {
    backend: { device: { queue: { onSubmittedWorkDone: fence } } },
  };
  const loader = new WorldLoadingScreen({
    show(visible, heading, text) {
      if (visible) classes.delete("hidden");
      else classes.add("hidden");
      if (heading) title.textContent = heading;
      if (text) detail.textContent = text;
    },
    report(value) {
      root.dataset.startupReport = value;
    },
  });
  loader.begin();
  const render = () =>
    loader.afterRender(
      world as unknown as World,
      prep as unknown as RenderPreparation,
      renderer as unknown as WebGPURenderer,
      new Vector3(),
      true,
      16,
      4,
    );
  return { loader, world, prep, renderer, classes, title, detail, render };
}
afterEach(() => vi.unstubAllGlobals());
describe("client startup integration", () => {
  it("waits for GPU completion but leaves distant horizon streaming in the background", async () => {
    let resolve!: () => void;
    const fence = vi.fn(
      () =>
        new Promise<void>((r) => {
          resolve = r;
        }),
    );
    const f = fixture(fence);
    f.world.chunks.queued = 100; // Unseen/background tasks do not block a finished first view.
    for (let i = 0; i < 32; i++) expect(f.render()).toBe(false);
    expect(fence).toHaveBeenCalledTimes(1);
    resolve();
    await Promise.resolve();
    for (let i = 0; i < 16; i++) f.render();
    expect(f.loader.ready).toBe(true);
    expect(f.classes.has("world-loading")).toBe(false);
    expect(f.classes.has("hidden")).toBe(true);
  });
  it("waits for batching, material preparation and terrain morphs", () => {
    const f = fixture();
    f.prep.pending = 2;
    expect(f.render()).toBe(false);
    expect(f.detail.textContent).toContain("2 tasks");
    f.prep.pending = 0;
    f.world.chunks.morphing = 1;
    expect(f.render()).toBe(false);
  });
  it("rejects stale GPU completion after changing worlds", async () => {
    let resolve!: () => void;
    const f = fixture(
      () =>
        new Promise<void>((r) => {
          resolve = r;
        }),
    );
    f.render();
    const previous = resolve;
    f.loader.begin();
    f.render();
    previous();
    await Promise.resolve();
    for (let i = 0; i < 32; i++) f.render();
    expect(f.loader.ready).toBe(false);
    resolve();
    await Promise.resolve();
    for (let i = 0; i < 16; i++) f.render();
    expect(f.loader.ready).toBe(true);
  });
  it("keeps generation errors visible and prevents callbacks after disposal", () => {
    const f = fixture();
    f.world.chunks.lastError = "Worker failed";
    expect(f.render()).toBe(false);
    expect(f.detail.textContent).toBe("Worker failed");
    f.loader.dispose();
    f.world.chunks.lastError = "late error";
    f.render();
    expect(f.detail.textContent).toBe("Worker failed");
  });
  it("supports WebGL without a native GPU fence", async () => {
    const f = fixture();
    Object.assign(f.renderer, { backend: {} });
    f.render();
    await Promise.resolve();
    for (let i = 0; i < 16; i++) f.render();
    expect(f.loader.ready).toBe(true);
  });
  it("shows a failed GPU fence instead of unlocking or silently retrying forever", async () => {
    const f = fixture(() => Promise.reject(new Error("Device lost")));
    f.render();
    await Promise.resolve();
    for (let i = 0; i < 32; i++) f.render();
    expect(f.loader.ready).toBe(false);
    expect(f.detail.textContent).toContain("Device lost");
  });
});
