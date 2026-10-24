import { describe, it, expect } from "vitest";
import * as THREE from "three/webgpu";
import { RenderPreparation } from "../src/core/RenderPreparation";
import { StreamingBudget } from "../src/core/StreamingBudget";

function fixture(compile?: () => Promise<unknown>) {
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000),
    root = new THREE.Group();
  camera.position.z = 10;
  scene.add(root);
  const light = new THREE.DirectionalLight();
  scene.add(light);
  const meshes = Array.from({ length: 3 }, () => {
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardNodeMaterial(),
      1,
    );
    mesh.setMatrixAt(0, new THREE.Matrix4());
    root.add(mesh);
    return mesh;
  });
  let target: THREE.RenderTarget | null = null,
    calls = 0;
  const renderer = {
    _frameBufferTarget: new THREE.RenderTarget(1, 1),
    coordinateSystem: THREE.WebGPUCoordinateSystem,
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.RenderTarget | null) => {
      target = t;
    },
    compileAsync: () => {
      calls++;
      return compile?.() ?? Promise.resolve();
    },
  };
  const queue = new RenderPreparation(
    renderer as unknown as THREE.WebGPURenderer,
    scene,
    camera,
  );
  return {
    scene,
    camera,
    root,
    meshes,
    light,
    queue,
    renderer,
    calls: () => calls,
  };
}
const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};
describe("streamed vegetation preparation", () => {
  it("shares the streaming limit while allowing bounded progress under sustained load", async () => {
    const f = fixture(),
      b = new StreamingBudget(1);
    f.queue.streamingBudget = b;
    f.queue.enqueue(f.root);
    b.beginFrame();
    b.charge(performance.now() - 2);
    f.queue.update();
    expect(f.calls()).toBe(0);
    for (let i = 0; i < 7; i++) {
      b.beginFrame();
      b.charge(performance.now() - 2);
      f.queue.update();
    }
    expect(f.calls()).toBe(1);
    await settle();
    f.queue.dispose();
  });
  it("reuses a prepared mesh after a lease change, recompiling only after a source change", async () => {
    const f = fixture(),
      mesh = f.meshes[0];
    f.queue.enqueue(mesh);
    f.queue.update();
    await settle();
    await settle();
    expect(f.calls()).toBe(1);
    mesh.userData.vegetationLease = 2;
    f.queue.enqueue(mesh);
    f.queue.update();
    expect(f.calls()).toBe(1);
    expect(mesh.visible).toBe(true);
    (mesh.material as THREE.Material).needsUpdate = true;
    f.queue.enqueue(mesh);
    f.queue.update();
    await settle();
    await settle();
    expect(f.calls()).toBe(2);
    f.queue.dispose();
  });
  it("does not reveal a newly leased mesh through an obsolete compilation callback", async () => {
    let finish!: () => void;
    const f = fixture(() => new Promise<void>((resolve) => (finish = resolve))),
      mesh = f.meshes[0];
    mesh.userData.vegetationLease = 1;
    f.queue.enqueue(mesh);
    f.queue.update();
    mesh.userData.vegetationLease = 3;
    mesh.visible = true;
    f.queue.enqueue(mesh);
    finish();
    await settle();
    await settle();
    expect(mesh.visible).toBe(false);
    f.queue.update();
    expect(mesh.visible).toBe(true);
    expect(f.calls()).toBe(1);
    f.queue.dispose();
  });
  it("prepares at most one mesh per frame and restores scene/camera/light state", async () => {
    let f: ReturnType<typeof fixture>;
    f = fixture(async () => {
      expect(f.camera.layers.mask).toBe(1 << 31);
      expect(f.meshes.filter((m) => m.visible)).toHaveLength(1);
      expect(f.renderer.getRenderTarget()).toBe(f.renderer._frameBufferTarget);
    });
    const masks = [f.camera.layers.mask, f.light.layers.mask];
    f.queue.enqueue(f.root);
    expect(f.meshes.every((m) => !m.visible)).toBe(true);
    expect(f.queue.pending).toBe(3);
    f.queue.update();
    f.queue.update();
    expect(f.calls()).toBe(1);
    expect([f.camera.layers.mask, f.light.layers.mask]).toEqual(masks);
    expect(f.renderer.getRenderTarget()).toBeNull();
    expect(f.meshes.every((m) => !m.visible)).toBe(true);
    await settle();
    expect(f.meshes.filter((m) => m.visible)).toHaveLength(1);
    expect(f.queue.pending).toBe(2);
    f.queue.update();
    await settle();
    expect(f.calls()).toBe(2);
    expect(f.queue.pending).toBe(1);
    f.queue.dispose();
  });
  it("rejects detached meshes and obsolete async completion after disposal", async () => {
    let finish!: () => void;
    const f = fixture(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    f.queue.enqueue(f.root);
    f.queue.update();
    f.root.removeFromParent();
    f.queue.dispose();
    finish();
    await settle();
    expect(f.queue.pending).toBe(0);
    expect(f.meshes.every((m) => !m.visible)).toBe(true);
  });
  it("restores visibility and reports a compilation failure without an unhandled rejection", async () => {
    const f = fixture(() => Promise.reject(new Error("compile failed")));
    f.queue.enqueue(f.root);
    f.queue.update();
    await settle();
    expect(f.queue.failures).toBe(1);
    expect(f.meshes.filter((m) => m.visible)).toHaveLength(1);
    f.queue.dispose();
    expect(f.meshes.every((m) => m.visible)).toBe(true);
  });
  it("does not change rendering or geometry when preparation is disabled", () => {
    const f = fixture(),
      q = new RenderPreparation(
        f.renderer as unknown as THREE.WebGPURenderer,
        f.scene,
        f.camera,
        false,
      ),
      geometry = f.meshes[0].geometry;
    q.enqueue(f.root);
    q.update();
    expect(q.pending).toBe(0);
    expect(f.calls()).toBe(0);
    expect(f.meshes.every((m) => m.visible)).toBe(true);
    expect(f.meshes[0].geometry).toBe(geometry);
    q.dispose();
  });
  it("prepares compatible objects together without skipping per-object compile/binding work", async () => {
    const f = fixture();
    for (const mesh of f.meshes.slice(1)) {
      mesh.geometry = f.meshes[0].geometry;
      mesh.material = f.meshes[0].material;
    }
    f.queue.isStartupRelevant = () => true;
    f.queue.enqueue(f.root);
    f.queue.update();
    expect(f.calls()).toBe(1);
    expect(f.queue.pending).toBe(3);
    await settle();
    await settle();
    expect(f.queue.pending).toBe(1);
    f.queue.update();
    await settle();
    await settle();
    expect(f.queue.pending).toBe(0);
    expect(f.queue.stats.compiled).toBe(3);
    expect(f.queue.stats.largestBatch).toBe(2);
    expect(f.meshes.every((m) => m.visible)).toBe(true);
    f.queue.dispose();
  });
  it("does not mix first-view objects with background objects in one preparation batch", async () => {
    const f = fixture();
    for (const mesh of f.meshes.slice(1)) {
      mesh.geometry = f.meshes[0].geometry;
      mesh.material = f.meshes[0].material;
    }
    f.queue.isStartupRelevant = (m) => m === f.meshes[0];
    f.queue.enqueue(f.root);
    expect(f.queue.pendingFor(f.queue.isStartupRelevant)).toBe(1);
    f.queue.update();
    await settle();
    await settle();
    expect(f.meshes[0].visible).toBe(true);
    expect(f.meshes[1].visible).toBe(false);
    expect(f.queue.pendingFor(f.queue.isStartupRelevant)).toBe(0);
    f.queue.update();
    await settle();
    await settle();
    expect(f.queue.pending).toBe(0);
    expect(f.calls()).toBe(2);
    f.queue.dispose();
  });
  it("skips intermediate source compilation while its prepared regional replacement owns visibility", async () => {
    const f = fixture();
    f.queue.enqueue(f.root);
    f.queue.supersede(f.meshes[0]);
    expect(f.queue.stats.superseded).toBe(1);
    expect(f.queue.pending).toBe(2);
    expect(f.meshes[0].visible).toBe(false);
    f.queue.update();
    await settle();
    await settle();
    expect(f.calls()).toBe(1);
    expect(f.meshes[0].visible).toBe(false);
    f.queue.dispose();
  });
});
