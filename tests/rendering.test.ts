import { describe, expect, it } from "vitest";
import { InstancedMesh, MeshStandardNodeMaterial } from "three/webgpu";
import { DetailResources, TerrainChunk } from "../src/world/TerrainChunk";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { defaultConfig as worldDefaults } from "../src/world/types";
import { FrameMetrics } from "../src/debug/FrameMetrics";
const defaultConfig = { ...worldDefaults, generatorVersion: 1 as const };

describe("streaming render performance regressions", () => {
  it("uses a population-independent instance shader path without drawing unused instances", () => {
    const data = new TerrainGenerator({
      ...defaultConfig,
      resolution: 4,
    }).generateChunk(0, 0);
    data.details = [
      { kind: "tree", x: 10, y: 20, z: 10, scale: 1, rotation: 0, tint: 0.5 },
      { kind: "tree", x: 20, y: 20, z: 20, scale: 1, rotation: 0, tint: 0.5 },
      { kind: "rock", x: 25, y: 20, z: 25, scale: 1, rotation: 0, tint: 0.5 },
    ];
    const material = new MeshStandardNodeMaterial(),
      resources = new DetailResources();
    const chunk = new TerrainChunk(data, 0, 0, 128, material, resources);
    const meshes = chunk.group.children.filter(
      (mesh): mesh is InstancedMesh => mesh instanceof InstancedMesh,
    );
    expect(meshes.map((mesh) => mesh.count)).toEqual([2, 2, 1]);
    expect(meshes.every((mesh) => mesh.instanceMatrix.count > 1000)).toBe(true);
    chunk.dispose();
    resources.dispose();
    material.dispose();
  });
  it("reports long wall-clock frames instead of hiding them behind the simulation cap", () => {
    const metrics = new FrameMetrics();
    for (let i = 0; i < 99; i++) metrics.record(10);
    metrics.record(250);
    expect(metrics.snapshot()).toMatchObject({
      max: 250,
      p95: 10,
      hitches: 1,
      samples: 100,
    });
    expect(metrics.snapshot().fps).toBeLessThan(81);
    metrics.reset();
    expect(metrics.snapshot().samples).toBe(0);
  });
});
