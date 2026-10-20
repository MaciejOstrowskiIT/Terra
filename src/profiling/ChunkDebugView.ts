import * as THREE from "three/webgpu";
import type { ChunkManager } from "../world/ChunkManager";
import type { PerformanceProfiler } from "./PerformanceProfiler";
export class ChunkDebugView {
  mode = "off";
  private mesh: THREE.LineSegments | null = null;
  constructor(
    private scene: THREE.Scene,
    private chunks: ChunkManager,
    private profiler: PerformanceProfiler,
    private chunkSize = () => 128,
  ) {}
  update(): void {
    if (this.mode === "off") {
      if (this.mesh) this.mesh.visible = false;
      return;
    }
    const positions: number[] = [],
      colors: number[] = [],
      latest = new Map(
        this.profiler.workers
          .all()
          .filter((w) => w.family === "terrain")
          .map((w) => [w.key, w.compute ?? 0]),
      );
    const add = (
      key: string,
      object: THREE.Object3D | null,
      near: boolean,
      pending = false,
    ) => {
      const sphere = (object as THREE.Mesh | null)?.geometry?.boundingSphere,
        size = this.chunkSize(),
        [cx, cz] = key.split(",").map(Number);
      const x = cx * size,
        z = cz * size,
        y = (sphere?.center.y ?? 0) + 8;
      const geometry = (object as THREE.Mesh | null)?.geometry,
        triangles = geometry ? (geometry.index?.count ?? 0) / 3 : 0;
      const bytes = geometry
        ? Object.values(geometry.attributes).reduce(
            (s, a) => s + a.array.byteLength,
            0,
          )
        : 0;
      const score =
        this.mode === "generation"
          ? (latest.get(key) ?? 0) / 150
          : this.mode === "triangles"
            ? triangles / 15000
            : this.mode === "memory"
              ? bytes / 1e6
              : near
                ? 1
                : 0;
      const color =
        this.mode === "status"
          ? new THREE.Color(pending ? "#f0b65c" : "#62c89b")
          : this.mode === "lod"
            ? near
              ? new THREE.Color("#eec96c")
              : new THREE.Color("#63bdcb")
            : new THREE.Color().setHSL(
                (1 - Math.min(1, score)) * 0.35,
                0.8,
                0.55,
              );
      for (const [a, b] of [
        [
          [x, y, z],
          [x + size, y, z],
        ],
        [
          [x + size, y, z],
          [x + size, y, z + size],
        ],
        [
          [x + size, y, z + size],
          [x, y, z + size],
        ],
        [
          [x, y, z + size],
          [x, y, z],
        ],
      ] as number[][][]) {
        positions.push(...a, ...b);
        for (let i = 0; i < 2; i++) colors.push(color.r, color.g, color.b);
      }
    };
    for (const [key, c] of this.chunks.chunks) add(key, c.terrainMesh, true);
    for (const [key, c] of this.chunks.distantChunks) add(key, c.mesh, false);
    if (this.mode === "status")
      for (const job of this.chunks.diagnosticJobs)
        add(job.key, null, job.level === "near", true);
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = new THREE.BufferGeometry();
    } else {
      this.mesh = new THREE.LineSegments(
        new THREE.BufferGeometry(),
        new THREE.LineBasicNodeMaterial({
          vertexColors: true,
          depthTest: false,
        }),
      );
      this.mesh.userData.profilerOverlay = true;
      this.mesh.frustumCulled = false;
      this.scene.add(this.mesh);
    }
    this.mesh.geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3),
    );
    this.mesh.geometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(colors, 3),
    );
    this.mesh.visible = true;
  }
  dispose(): void {
    if (this.mesh) {
      this.mesh.removeFromParent();
      this.mesh.geometry.dispose();
      (this.mesh.material as THREE.Material).dispose();
    }
    this.mesh = null;
  }
}
