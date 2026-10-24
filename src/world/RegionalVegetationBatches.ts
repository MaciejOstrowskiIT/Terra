import * as THREE from "three/webgpu";
import type { TerrainChunk } from "./TerrainChunk";
import { VegetationBatchPool } from "./VegetationBatchPool";
import { freezeWorldTransforms } from "./StaticWorldTransforms";
import { profileObject } from "../profiling/ProfileTags";
import { profiler } from "../profiling/PerformanceProfiler";

interface Source {
  mesh: THREE.InstancedMesh;
  group: RegionBatch;
  transform: THREE.Matrix4;
  offset: number;
}
interface RegionBatch {
  key: string;
  x: number;
  z: number;
  sources: Set<Source>;
  active: THREE.InstancedMesh | null;
  pending: {
    mesh: THREE.InstancedMesh;
    entries: { source: Source; offset: number }[];
  } | null;
  dirty: boolean;
}

/** Presentation only. Detached source meshes retain exact chunk-local targeting IDs. */
export class RegionalVegetationBatches {
  readonly pool = new VegetationBatchPool(128, 32, 32 * 1024 * 1024);
  readonly stats = {
    batches: 0,
    sources: 0,
    instances: 0,
    rebuildMs: 0,
    rebuilt: 0,
  };
  private groups = new Map<string, RegionBatch>();
  private chunks = new Map<TerrainChunk, Source[]>();
  private sources = new Map<THREE.InstancedMesh, Source>();
  private matrix = new THREE.Matrix4();
  private color = new THREE.Color();
  constructor(
    private scene: THREE.Scene,
    private size: number,
    private prepare: (mesh: THREE.Object3D) => void,
    private supersede: (mesh: THREE.InstancedMesh) => void = () => {},
  ) {}
  get pending(): number {
    let n = 0;
    for (const g of this.groups.values()) if (g.dirty || g.pending) n++;
    return n;
  }
  pendingFor(relevant: (x: number, z: number) => boolean): number {
    let count = 0;
    for (const g of this.groups.values())
      if ((g.dirty || g.pending) && relevant(g.x / this.size, g.z / this.size))
        count++;
    return count;
  }
  add(chunk: TerrainChunk, cx: number, cz: number): void {
    const entries: Source[] = [],
      x = Math.floor(cx / 2) * this.size * 2,
      z = Math.floor(cz / 2) * this.size * 2;
    for (const mesh of chunk.vegetationMeshes) {
      if (
        !mesh.userData.regionalEligible ||
        mesh.count > 4096 ||
        Array.isArray(mesh.material)
      )
        continue;
      const key = `${x},${z}:${mesh.geometry.id}:${mesh.material.uuid}`;
      let g = this.groups.get(key);
      if (!g) {
        g = {
          key,
          x,
          z,
          sources: new Set(),
          active: null,
          pending: null,
          dirty: true,
        };
        this.groups.set(key, g);
      }
      let count = mesh.count;
      for (const s of g.sources) count += s.mesh.count;
      // Oversized mod batches keep their original rendering; no instances are dropped.
      if (count > 4096) continue;
      const source: Source = {
        mesh,
        group: g,
        offset: -1,
        transform: new THREE.Matrix4()
          .makeTranslation(-x, 0, -z)
          .multiply(mesh.matrixWorld),
      };
      entries.push(source);
      g.sources.add(source);
      g.dirty = true;
      this.sources.set(mesh, source);
    }
    this.chunks.set(chunk, entries);
    chunk.onBatchDispose = () => this.remove(chunk);
    chunk.onInstanceChanged = (mesh, index) => this.changed(mesh, index);
  }
  private write(
    target: THREE.InstancedMesh,
    source: Source,
    index: number,
    offset: number,
  ): void {
    source.mesh.getMatrixAt(index, this.matrix);
    this.matrix.premultiply(source.transform);
    target.setMatrixAt(offset + index, this.matrix);
    if (source.mesh.instanceColor) {
      source.mesh.getColorAt(index, this.color);
      target.setColorAt(offset + index, this.color);
    }
  }
  private changed(mesh: THREE.InstancedMesh, index: number): void {
    const s = this.sources.get(mesh);
    if (!s) return;
    if (s.group.active && s.offset >= 0) {
      this.write(s.group.active, s, index, s.offset);
      s.group.active.instanceMatrix.addUpdateRange((s.offset + index) * 16, 16);
      s.group.active.instanceMatrix.needsUpdate = true;
    }
    if (s.group.pending) {
      const e = s.group.pending.entries.find((e) => e.source === s);
      if (e) {
        this.write(s.group.pending.mesh, s, index, e.offset);
        s.group.pending.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
  remove(chunk: TerrainChunk): void {
    const entries = this.chunks.get(chunk);
    if (!entries) return;
    for (const s of entries) {
      const g = s.group;
      if (g.active && s.offset >= 0) {
        this.matrix.makeScale(0, 0, 0);
        for (let i = 0; i < s.mesh.count; i++)
          g.active.setMatrixAt(s.offset + i, this.matrix);
        g.active.instanceMatrix.addUpdateRange(
          s.offset * 16,
          s.mesh.count * 16,
        );
        g.active.instanceMatrix.needsUpdate = true;
      }
      g.sources.delete(s);
      this.sources.delete(s.mesh);
      g.dirty = true;
      if (g.pending) {
        this.pool.release(g.pending.mesh);
        g.pending = null;
      }
      if (!g.sources.size) {
        if (g.active) this.pool.release(g.active);
        this.groups.delete(g.key);
      }
    }
    this.chunks.delete(chunk);
    chunk.onBatchDispose = () => {};
    chunk.onInstanceChanged = () => {};
  }
  private commit(g: RegionBatch): void {
    if (!g.pending || g.dirty || !g.pending.mesh.visible) return;
    if (g.active) this.pool.release(g.active);
    g.active = g.pending.mesh;
    for (const e of g.pending.entries) {
      e.source.offset = e.offset;
      e.source.mesh.removeFromParent();
    }
    g.pending = null;
  }
  update(deadline: number): void {
    const start = performance.now();
    let rebuilt = false,
      instances = 0,
      sources = 0,
      active = 0;
    for (const g of this.groups.values()) {
      this.commit(g);
      if (g.sources.size < 2 && !g.active && !g.pending) {
        g.dirty = false;
        continue;
      }
      if (g.dirty && !rebuilt && performance.now() < deadline) {
        if (g.pending) this.pool.release(g.pending.mesh);
        const first = g.sources.values().next().value;
        if (!first) continue;
        let count = 0;
        for (const s of g.sources) count += s.mesh.count;
        const mesh = this.pool.acquire(
            first.mesh.geometry,
            first.mesh.material as THREE.Material,
            count,
          ),
          entries: { source: Source; offset: number }[] = [];
        let offset = 0;
        for (const s of g.sources) {
          entries.push({ source: s, offset });
          for (let i = 0; i < s.mesh.count; i++) this.write(mesh, s, i, offset);
          offset += s.mesh.count;
        }
        mesh.instanceMatrix.addUpdateRange(0, count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.addUpdateRange(0, count * 3);
        mesh.instanceColor!.needsUpdate = true;
        mesh.computeBoundingSphere();
        if (mesh.boundingSphere) mesh.boundingSphere.radius += 2;
        mesh.userData.regionalSpan = 2;
        mesh.position.set(g.x, 0, g.z);
        mesh.updateMatrix();
        this.scene.add(mesh);
        freezeWorldTransforms(mesh);
        profileObject(
          mesh,
          "Vegetation",
          String(first.mesh.userData.profileFeature ?? "vegetation"),
          "Regional vegetation 2x2",
        );
        g.pending = { mesh, entries };
        g.dirty = false;
        this.prepare(mesh);
        for (const source of g.sources) this.supersede(source.mesh);
        this.commit(g);
        rebuilt = true;
        this.stats.rebuilt++;
      }
      if (g.active) {
        active++;
        instances += g.active.count;
      }
      sources += g.sources.size;
    }
    Object.assign(this.stats, {
      batches: active,
      sources,
      instances,
      rebuildMs: performance.now() - start,
    });
    for (const [key, value] of Object.entries(this.stats))
      profiler.setCounter(`vegetation.regional.${key}`, value);
  }
  clear(): void {
    for (const chunk of this.chunks.keys()) this.remove(chunk);
  }
  dispose(): void {
    this.clear();
    this.pool.dispose();
  }
}
