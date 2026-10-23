import { describe, expect, it, vi } from "vitest";
import { MeshStandardNodeMaterial, Texture } from "three/webgpu";
import {
  createWaterNormalTexture,
  waterSurfaceDetail,
} from "../src/world/WaterSurfaceDetail";

describe("water detail texture", () => {
  it("builds deterministic normalized mip-filtered normals with a bounded allocation", () => {
    const a = createWaterNormalTexture(),
      b = createWaterNormalTexture();
    expect(a.image.width).toBe(128);
    expect(a.image.height).toBe(128);
    expect(a.image.data).toEqual(b.image.data);
    expect(a.image.data.byteLength).toBe(65536);
    expect(a.generateMipmaps).toBe(true);
    const data = a.image.data;
    for (let i = 0; i < data.length; i += 4) {
      const length = Math.hypot(
        (data[i] / 255) * 2 - 1,
        (data[i + 1] / 255) * 2 - 1,
        (data[i + 2] / 255) * 2 - 1,
      );
      expect(Math.abs(length - 1)).toBeLessThan(0.01); // 8-bit quantization.
      expect(data[i + 3]).toBe(255);
    }
    a.dispose();
    b.dispose();
  });

  it("shares normals across materials and disposes them only after the last user", () => {
    const a = new MeshStandardNodeMaterial(),
      b = new MeshStandardNodeMaterial();
    waterSurfaceDetail(a);
    waterSurfaceDetail(b);
    const textures = (material: MeshStandardNodeMaterial) => {
      const found = new Set<Texture>();
      material.normalNode!.traverse((node) => {
        const n = node as typeof node & {
          isTextureNode?: boolean;
          value?: unknown;
        };
        if (n.isTextureNode && n.value instanceof Texture) found.add(n.value);
      });
      return [...found];
    };
    const first = textures(a),
      second = textures(b);
    expect(first).toHaveLength(1);
    expect(second).toEqual(first);
    const disposed = vi.fn();
    first[0].addEventListener("dispose", disposed);
    a.dispose();
    a.dispose();
    expect(disposed).not.toHaveBeenCalled();
    b.dispose();
    expect(disposed).toHaveBeenCalledOnce();
  });
});
