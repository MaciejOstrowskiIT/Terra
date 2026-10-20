import { afterEach, describe, it, expect, vi } from "vitest";
import { Scene, PerspectiveCamera, Fog } from "three/webgpu";
import Nodes from "three/src/renderers/common/nodes/Nodes.js";
import { SceneFog } from "../src/world/SceneFog";
import { WaterPresentation } from "../src/water/WaterPresentation";
import type { WaterVolumeSystem } from "../src/water/WaterVolumeSystem";
import type { PlayerController } from "../src/player/PlayerController";
afterEach(() => vi.unstubAllGlobals());
describe("underwater rendering transitions", () => {
  it("keeps the real Three.js fog node/cache key stable through surface, underwater and disabled-fog transitions", () => {
    const scene = new Scene(),
      fog = new SceneFog(scene),
      nodes = new Nodes(
        {} as ConstructorParameters<typeof Nodes>[0],
        {} as ConstructorParameters<typeof Nodes>[1],
      );
    const object = scene.fog,
      node = nodes.getFogNode(scene)!,
      key = node.getCacheKey();
    for (let i = 0; i < 60; i++) {
      fog.surface("#dbe6dd", 20, 900);
      fog.underwater(14);
      fog.disable();
      fog.surface("#101b22", 5, 115);
      expect(scene.fog).toBe(object);
      expect(nodes.getFogNode(scene)).toBe(node);
      expect(nodes.getFogNode(scene)!.getCacheKey()).toBe(key);
    }
    // Demonstrate why the old object swap invalidated renderer node state.
    scene.fog = new Fog("#164657", 0.4, 14);
    expect(nodes.getFogNode(scene)).not.toBe(node);
  });
  it("crosses repeatedly without synchronous layout reads and ignores small surface oscillations", () => {
    const elements: {
        removed: boolean;
        id: string;
        className: string;
        hidden: boolean;
        textContent: string | null;
      }[] = [],
      classes = new Set<string>();
    const bodyToggle = vi.fn((key: string, on: boolean) =>
      on ? classes.add(key) : classes.delete(key),
    );
    vi.stubGlobal("document", {
      body: {
        append: vi.fn(),
        classList: {
          toggle: bodyToggle,
          remove: (key: string) => classes.delete(key),
        },
      },
      createElement: () => {
        const element = {
          removed: false,
          id: "",
          className: "",
          hidden: false,
          textContent: null as string | null,
          setAttribute: vi.fn(),
          classList: { toggle: vi.fn() },
          remove() {
            this.removed = true;
          },
          get offsetWidth(): number {
            throw new Error("Forced synchronous layout at the water surface");
          },
        };
        elements.push(element);
        return element;
      },
    });
    const scene = new Scene(),
      fog = new SceneFog(scene),
      view = new WaterPresentation(fog),
      camera = new PerspectiveCamera(),
      p = {
        stats: { oxygen: 100 },
        swimming: { active: true },
      } as PlayerController;
    const water: Pick<WaterVolumeSystem, "query"> = {
      query: () => ({
        isInside: camera.position.y <= 2,
        depth: 5,
        surfaceHeight: 2,
        bottomHeight: -3,
        waterType: "river",
        id: "test",
        flowVelocity: { x: 0, y: 0, z: 0 },
      }),
    };
    const render = (y: number) => {
      camera.position.y = y;
      fog.surface("#dbe6dd", 20, 900);
      return view.update(camera, p, water);
    };
    try {
      for (let i = 0; i < 20; i++) {
        expect(render(1.9)).toBe(true);
        expect(fog.value.far).toBe(10);
        const toggles = bodyToggle.mock.calls.length;
        for (const y of [1.999, 2.001, 1.998, 2.03])
          expect(render(y)).toBe(true);
        expect(bodyToggle.mock.calls.length).toBe(toggles);
        expect(render(2.1)).toBe(false);
        expect(fog.value.far).toBe(900);
        expect(render(1.99)).toBe(false);
        expect(scene.fog).toBe(fog.value);
      }
      expect(classes.has("underwater")).toBe(false);
    } finally {
      view.dispose();
      expect(elements.every((e) => e.removed)).toBe(true);
    }
  });
});
