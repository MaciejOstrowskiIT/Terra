import { describe, expect, it, vi } from "vitest";
import { PerspectiveCamera, Scene } from "three/webgpu";
import { Water } from "../src/world/Water";

describe("ocean surface anchoring", () => {
  it("keeps geometry stationary within a tile and covers camera motion across tile boundaries", () => {
    const scene = new Scene(),
      camera = new PerspectiveCamera(),
      water = new Water(scene);
    const geometry = water.mesh.geometry,
      material = water.mesh.material;
    for (const [x, z] of [
      [1, 2],
      [200, 250],
      [255.9, 255.9],
    ]) {
      camera.position.set(x, 40, z);
      water.update(camera, 3);
      expect(water.mesh.position.toArray()).toEqual([0, 3, 0]);
    }
    for (const [x, z] of [
      [256, 257],
      [-0.1, -260],
      [15000, -15000],
    ]) {
      camera.position.set(x, 40, z);
      water.update(camera, 3);
      expect(Math.abs(water.mesh.position.x - x)).toBeLessThan(256);
      expect(Math.abs(water.mesh.position.z - z)).toBeLessThan(256);
      expect(water.mesh.position.y).toBe(3);
      expect(water.mesh.geometry).toBe(geometry);
      expect(water.mesh.material).toBe(material);
    }
    water.update(camera, 7);
    expect(water.mesh.position.y).toBe(7);
    water.dispose();
  });

  it("releases retained ocean resources on disposal", () => {
    const scene = new Scene(),
      water = new Water(scene);
    const geometryDisposed = vi.fn(),
      materialDisposed = vi.fn();
    water.mesh.geometry.addEventListener("dispose", geometryDisposed);
    const material = water.mesh.material;
    if (Array.isArray(material)) throw new Error("Expected one ocean material");
    material.addEventListener("dispose", materialDisposed);
    water.dispose();
    expect(scene.children).not.toContain(water.mesh);
    expect(geometryDisposed).toHaveBeenCalledOnce();
    expect(materialDisposed).toHaveBeenCalledOnce();
  });
});
