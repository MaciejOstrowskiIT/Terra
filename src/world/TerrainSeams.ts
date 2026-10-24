import * as THREE from "three/webgpu";
import type { ChunkManager } from "./ChunkManager";
import type { DistantTerrain } from "./DistantTerrain";
import type { ChunkData } from "./types";
import { HORIZON_SPAN } from "./DistantTerrainData";
import { profiler } from "../profiling/PerformanceProfiler";
const surfaceAttributes = [
  "position",
  "normal",
  "color",
  "biomeColor",
] as const;
const shadingAttributes = ["normal", "color", "biomeColor"] as const;

interface Surface {
  geometry: THREE.BufferGeometry;
  data: ChunkData;
  indices: Uint32Array;
  x: number;
  z: number;
  size: number;
  n: number;
  horizonKey?: string;
}
interface Edge {
  surface: Surface;
  parts: number;
  fractions: number[];
}
interface Triangle {
  surface: Surface;
  vertices: [number, number, number];
  edges: [Edge | null, Edge | null, Edge | null];
}
interface SeamGroup {
  surface: Surface;
  canonical: Uint32Array;
  position: object;
  dependencies: Map<Surface, { position: object; indices: Uint32Array }>;
  plans: Triangle[];
  start: number;
  capacity: number;
  count: number;
  indices: Uint32Array;
  bounds: THREE.Box3;
  dirty: boolean;
}
const neighbors = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

/** Replace only coarse boundary triangles with a tessellated transition strip.
 * Fine geometry, cave holes, collision buffers and persistent terrain are untouched.
 * One draw for all strips; no vertical walls and no per-chunk materials.
 */
export class TerrainSeams {
  readonly mesh: THREE.Mesh;
  readonly stats = {
    triangles: 0,
    vertices: 0,
    rebuildMs: 0,
    bytes: 0,
    rebuilds: 0,
    topologyMs: 0,
    fillMs: 0,
    rebuiltSurfaces: 0,
    updatedVertices: 0,
  };
  private geometry = new THREE.BufferGeometry();
  private groups = new Map<THREE.BufferGeometry, SeamGroup>();
  private surfaceCache = new WeakMap<THREE.BufferGeometry, Surface>();
  private morphs = new Set<THREE.BufferGeometry>();
  private previousMorphs = new Set<THREE.BufferGeometry>();
  private free: { start: number; capacity: number }[] = [];
  private highWater = 0;
  private indicesDirty = false;
  private bounds = new THREE.Box3();
  private loaded = new Map<string, Surface>();
  private chunkRevision = -1;
  private horizonRevision = -1;
  private capacity = 0;
  private horizonDependencies = new Map<
    string,
    THREE.BufferGeometry | undefined
  >();
  constructor(
    private scene: THREE.Scene,
    material: THREE.Material,
    private size: number,
  ) {
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.name = "Terrain LOD transition strips";
    this.mesh.visible = false;
    this.mesh.matrixAutoUpdate = false;
    this.scene.add(this.mesh);
  }
  update(chunks: ChunkManager, horizon: DistantTerrain): void {
    let changed = this.chunkRevision !== chunks.revision;
    if (this.horizonRevision !== horizon.surfaceRevision) {
      for (const [key, geometry] of this.horizonDependencies)
        if (horizon.patches.get(key)?.geometry !== geometry) {
          changed = true;
          break;
        }
      this.horizonRevision = horizon.surfaceRevision;
    }
    this.morphs.clear();
    for (const c of chunks.chunks.values())
      if (c.morph.active) this.morphs.add(c.terrainMesh.geometry);
    for (const c of chunks.distantChunks.values())
      if (c.morph.active) this.morphs.add(c.mesh.geometry);
    this.stats.updatedVertices = 0;
    if (!changed && !this.morphs.size && !this.previousMorphs.size) {
      this.stats.rebuildMs = 0;
      this.stats.topologyMs = this.stats.fillMs = 0;
      profiler.setCounter("terrain.seams.updateMs", 0);
      return;
    }
    const start = performance.now();
    if (changed) this.topology(chunks, horizon);
    const filledAt = performance.now();
    for (const group of this.groups.values()) {
      let update =
        group.dirty ||
        this.morphs.has(group.surface.geometry) ||
        this.previousMorphs.has(group.surface.geometry);
      if (!update)
        for (const dependency of group.dependencies.keys())
          if (
            this.morphs.has(dependency.geometry) ||
            this.previousMorphs.has(dependency.geometry)
          ) {
            update = true;
            break;
          }
      if (update) this.fill(group);
    }
    this.finishBuffers();
    this.stats.topologyMs = filledAt - start;
    this.stats.fillMs = performance.now() - filledAt;
    const previous = this.previousMorphs;
    this.previousMorphs = this.morphs;
    this.morphs = previous;
    this.chunkRevision = chunks.revision;
    this.horizonRevision = horizon.surfaceRevision;
    this.stats.rebuildMs = performance.now() - start;
    profiler.setCounter("terrain.seams.triangles", this.stats.triangles);
    profiler.setCounter("terrain.seams.updateMs", this.stats.rebuildMs);
    profiler.setCounter("terrain.seams.bytes", this.stats.bytes);
  }
  private writeIndices(surface: Surface, indices: Uint32Array): void {
    const index = surface.geometry.index!;
    index.array.set(indices);
    index.needsUpdate = true;
    surface.geometry.setDrawRange(0, indices.length);
  }
  private topology(chunks: ChunkManager, horizon: DistantTerrain): void {
    // Candidate discovery is cheap; only locally changed surfaces are retessellated.
    const current = new Set<THREE.BufferGeometry>();
    for (const c of chunks.chunks.values()) current.add(c.terrainMesh.geometry);
    for (const c of chunks.distantChunks.values()) current.add(c.mesh.geometry);
    for (const p of horizon.patches.values()) current.add(p.geometry);
    this.loaded.clear();
    this.horizonDependencies.clear();
    for (const [key, c] of chunks.chunks)
      this.loaded.set(key, this.surface(c.data, c.terrainMesh.geometry, key));
    for (const [key, c] of chunks.distantChunks)
      this.loaded.set(key, this.surface(c.data, c.mesh.geometry, key));
    const candidates = new Map<THREE.BufferGeometry, Surface>();
    const dependencies = new Map<THREE.BufferGeometry, Set<Surface>>();
    const candidate = (surface: Surface, fine: Surface) => {
      candidates.set(surface.geometry, surface);
      let deps = dependencies.get(surface.geometry);
      if (!deps) {
        deps = new Set();
        dependencies.set(surface.geometry, deps);
      }
      deps.add(fine);
    };
    for (const fine of this.loaded.values()) {
      const x = Math.round(fine.x / this.size),
        z = Math.round(fine.z / this.size);
      for (const [dx, dz] of neighbors) {
        const neighbor = this.loaded.get(`${x + dx},${z + dz}`);
        if (neighbor) {
          if (neighbor.size / neighbor.n > fine.size / fine.n)
            candidate(neighbor, fine);
        } else {
          const hkey = `${Math.floor((x + dx) / HORIZON_SPAN)},${Math.floor((z + dz) / HORIZON_SPAN)}`;
          const patch = horizon.patches.get(hkey);
          this.horizonDependencies.set(hkey, patch?.geometry);
          if (patch) {
            const surface = this.surface(
              patch.data,
              patch.geometry,
              hkey,
              this.size * HORIZON_SPAN,
            );
            surface.indices = patch.surfaceIndices;
            surface.horizonKey = hkey;
            candidate(surface, fine);
          }
        }
      }
    }
    for (const [geometry, group] of this.groups)
      if (!candidates.has(geometry)) {
        if (current.has(geometry)) {
          const s = group.surface,
            canonical = s.horizonKey
              ? horizon.patches.get(s.horizonKey)?.surfaceIndices
              : s.data.indices;
          if (canonical) this.writeIndices(s, canonical);
          if (s.horizonKey) horizon.batches.changed(s.horizonKey);
        }
        this.release(group);
        this.groups.delete(geometry);
        this.indicesDirty = true;
      }
    for (const surface of candidates.values()) {
      const deps = dependencies.get(surface.geometry)!;
      let group = this.groups.get(surface.geometry);
      if (
        group &&
        group.canonical === surface.indices &&
        group.position === surface.geometry.getAttribute("position") &&
        group.dependencies.size === deps.size
      ) {
        let same = true;
        for (const fine of deps) {
          const cached = group.dependencies.get(fine);
          if (
            !cached ||
            cached.position !== fine.geometry.getAttribute("position") ||
            cached.indices !== fine.indices
          ) {
            same = false;
            break;
          }
        }
        if (same) continue;
      }
      const plans: Triangle[] = [];
      const keep = new Uint32Array(surface.indices.length);
      let kept = 0;
      const p = surface.geometry.getAttribute("position");
      for (let i = 0; i < surface.indices.length; i += 3) {
        const v0 = surface.indices[i],
          v1 = surface.indices[i + 1],
          v2 = surface.indices[i + 2];
        let edges: [Edge | null, Edge | null, Edge | null] | null = null;
        for (let e = 0; e < 3; e++) {
          const a = e === 0 ? v0 : e === 1 ? v1 : v2,
            b = e === 0 ? v1 : e === 1 ? v2 : v0,
            dx = p.getX(b) - p.getX(a),
            dz = p.getZ(b) - p.getZ(a);
          if (
            (Math.abs(dx) > 1e-5 && Math.abs(dz) > 1e-5) ||
            Math.hypot(dx, dz) < 1e-5
          )
            continue;
          const boundary =
            Math.abs(dx) < 1e-5
              ? (surface.x + p.getX(a)) / this.size
              : (surface.z + p.getZ(a)) / this.size;
          if (Math.abs(boundary - Math.round(boundary)) > 1e-6) continue;
          const length = Math.hypot(dx, dz),
            wx =
              surface.x + (p.getX(a) + p.getX(b)) / 2 - (dz / length) * 0.001,
            wz =
              surface.z + (p.getZ(a) + p.getZ(b)) / 2 + (dx / length) * 0.001;
          const fine = this.loaded.get(
            `${Math.floor(wx / this.size)},${Math.floor(wz / this.size)}`,
          );
          if (
            !fine ||
            fine.geometry === surface.geometry ||
            fine.size / fine.n >= surface.size / surface.n
          )
            continue;
          // Restrict to the actual shared tile edge, not an interior cell edge.
          const mx = surface.x + (p.getX(a) + p.getX(b)) / 2,
            mz = surface.z + (p.getZ(a) + p.getZ(b)) / 2;
          if (
            Math.abs(dx) < 1e-5
              ? Math.min(
                  Math.abs(mx - fine.x),
                  Math.abs(mx - fine.x - fine.size),
                ) > 1e-4
              : Math.min(
                  Math.abs(mz - fine.z),
                  Math.abs(mz - fine.z - fine.size),
                ) > 1e-4
          )
            continue;
          const fractions = [0],
            step = fine.size / fine.n;
          const from =
            Math.abs(dx) > 1e-5
              ? surface.x + p.getX(a) - fine.x
              : surface.z + p.getZ(a) - fine.z;
          const span = Math.abs(dx) > 1e-5 ? dx : dz;
          for (
            let k = Math.floor(Math.min(from, from + span) / step) + 1;
            k * step < Math.max(from, from + span) - 1e-5;
            k++
          ) {
            const t = (k * step - from) / span;
            if (t > 1e-5 && t < 1 - 1e-5) fractions.push(t);
          }
          fractions.sort((a, b) => a - b);
          edges ??= [null, null, null];
          edges[e] = { surface: fine, parts: fractions.length, fractions };
        }
        if (edges) plans.push({ surface, vertices: [v0, v1, v2], edges });
        else {
          keep[kept++] = v0;
          keep[kept++] = v1;
          keep[kept++] = v2;
        }
      }
      const count = this.vertexCount(plans);
      if (group && group.capacity < count) {
        this.release(group);
        this.groups.delete(surface.geometry);
        group = undefined;
      }
      if (!group) {
        const block = this.allocate(Math.max(1, count));
        group = {
          surface,
          canonical: surface.indices,
          position: p,
          dependencies: new Map(),
          plans,
          start: block.start,
          capacity: block.capacity,
          count,
          indices: new Uint32Array(Math.max(1, count * 3)),
          bounds: new THREE.Box3(),
          dirty: true,
        };
        this.groups.set(surface.geometry, group);
      }
      group.plans = plans;
      group.count = count;
      group.canonical = surface.indices;
      group.position = p;
      group.dirty = true;
      if (group.indices.length < count * 3)
        group.indices = new Uint32Array(count * 3);
      group.dependencies.clear();
      for (const fine of deps)
        group.dependencies.set(fine, {
          position: fine.geometry.getAttribute("position"),
          indices: fine.indices,
        });
      this.indicesDirty = true;
      this.stats.rebuiltSurfaces++;
      this.writeIndices(surface, keep.subarray(0, kept));
      if (surface.horizonKey) horizon.batches.changed(surface.horizonKey);
    }
    horizon.batches.flush();
    this.stats.rebuilds++;
  }
  private surface(
    data: ChunkData,
    geometry: THREE.BufferGeometry,
    key: string,
    size = this.size,
  ): Surface {
    const cached = this.surfaceCache.get(geometry);
    if (cached) {
      cached.data = data;
      cached.indices = data.indices;
      cached.n =
        data.gridResolution ??
        Math.round(Math.sqrt(data.positions.length / 3)) - 1;
      return cached;
    }
    const [x, z] = key.split(",").map(Number);
    const surface: Surface = {
      data,
      geometry,
      indices: data.indices,
      x: x * size,
      z: z * size,
      size,
      n:
        data.gridResolution ??
        Math.round(Math.sqrt(data.positions.length / 3)) - 1,
    };
    this.surfaceCache.set(geometry, surface);
    return surface;
  }
  private reserve(vertices: number): void {
    if (vertices <= this.capacity) return;
    this.capacity = Math.max(256, 2 ** Math.ceil(Math.log2(vertices)));
    const previous = this.geometry;
    this.geometry = new THREE.BufferGeometry();
    for (const name of surfaceAttributes) {
      const array = new Float32Array(this.capacity * 3);
      const old = previous.getAttribute(name);
      if (old) array.set(old.array);
      this.geometry.setAttribute(name, new THREE.BufferAttribute(array, 3));
    }
    this.geometry.setIndex(
      new THREE.BufferAttribute(new Uint32Array(this.capacity * 3), 1),
    );
    this.mesh.geometry = this.geometry;
    previous.dispose();
    this.stats.bytes = this.capacity * 60;
    this.indicesDirty = true;
  }
  private vertexCount(plans: readonly Triangle[]): number {
    let count = 0;
    for (const p of plans) {
      count += 4;
      for (const edge of p.edges) if (edge) count += edge.parts - 1;
    }
    return count;
  }
  private allocate(count: number): { start: number; capacity: number } {
    const capacity = 2 ** Math.ceil(Math.log2(Math.max(16, count)));
    for (let i = 0; i < this.free.length; i++) {
      const block = this.free[i];
      if (block.capacity < capacity) continue;
      const start = block.start;
      block.start += capacity;
      block.capacity -= capacity;
      if (!block.capacity) this.free.splice(i, 1);
      return { start, capacity };
    }
    const start = this.highWater;
    this.highWater += capacity;
    this.reserve(this.highWater);
    return { start, capacity };
  }
  private release(group: SeamGroup): void {
    this.free.push({ start: group.start, capacity: group.capacity });
    this.free.sort((a, b) => a.start - b.start);
    for (let i = 1; i < this.free.length;) {
      const a = this.free[i - 1],
        b = this.free[i];
      if (a.start + a.capacity === b.start) {
        a.capacity += b.capacity;
        this.free.splice(i, 1);
      } else i++;
    }
    const last = this.free[this.free.length - 1];
    if (last && last.start + last.capacity === this.highWater) {
      this.highWater = last.start;
      this.free.pop();
    }
  }
  /** Exact linear interpolation of a regular heightfield boundary. */
  private sample(
    surface: Surface,
    name: string,
    wx: number,
    wz: number,
    component: number,
  ): number {
    const u = Math.max(
        0,
        Math.min(surface.n, ((wx - surface.x) / surface.size) * surface.n),
      ),
      v = Math.max(
        0,
        Math.min(surface.n, ((wz - surface.z) / surface.size) * surface.n),
      ),
      ix = Math.min(surface.n - 1, Math.floor(u)),
      iz = Math.min(surface.n - 1, Math.floor(v)),
      fx = u - ix,
      fz = v - iz,
      a = iz * (surface.n + 1) + ix,
      array = surface.geometry.getAttribute(name).array,
      h0 = array[a * 3 + component],
      h1 = array[(a + 1) * 3 + component],
      h2 = array[(a + surface.n + 1) * 3 + component],
      h3 = array[(a + surface.n + 2) * 3 + component];
    return fx + fz <= 1
      ? h0 + (h1 - h0) * fx + (h2 - h0) * fz
      : h3 + (h2 - h3) * (1 - fx) + (h1 - h3) * (1 - fz);
  }
  private fill(group: SeamGroup): void {
    const attributes = this.geometry.attributes as Record<
        string,
        THREE.BufferAttribute
      >,
      index = group.indices;
    let vertex = group.start,
      triangle = 0;
    for (const plan of group.plans) {
      const s = plan.surface,
        p = s.geometry.getAttribute("position"),
        start = vertex;
      // Triangles keep their original winding; a center fan handles two refined
      // edges at corners without degenerate or overlapping corner strips.
      for (let edge = 0; edge < 3; edge++) {
        const a = plan.vertices[edge],
          b = plan.vertices[(edge + 1) % 3],
          refine = plan.edges[edge],
          prev = plan.edges[(edge + 2) % 3],
          parts = refine?.parts ?? 1;
        for (let j = 0; j < parts; j++) {
          const t = refine ? refine.fractions[j] : 0,
            wx = s.x + p.getX(a) + (p.getX(b) - p.getX(a)) * t,
            wz = s.z + p.getZ(a) + (p.getZ(b) - p.getZ(a)) * t;
          const fine = refine?.surface ?? (j === 0 ? prev?.surface : undefined);
          attributes.position.setXYZ(
            vertex,
            wx,
            fine
              ? this.sample(fine, "position", wx, wz, 1)
              : p.getY(a) + (p.getY(b) - p.getY(a)) * t,
            wz,
          );
          for (const name of shadingAttributes) {
            const input =
              s.geometry.getAttribute(name) ?? s.geometry.getAttribute("color");
            for (let k = 0; k < 3; k++)
              (attributes[name].array as Float32Array)[vertex * 3 + k] = fine
                ? this.sample(fine, name, wx, wz, k)
                : input.array[a * 3 + k] +
                  (input.array[b * 3 + k] - input.array[a * 3 + k]) * t;
          }
          vertex++;
        }
      }
      const center = vertex++;
      for (const name of surfaceAttributes) {
        const input =
          s.geometry.getAttribute(name) ?? s.geometry.getAttribute("color");
        for (let k = 0; k < 3; k++)
          (attributes[name].array as Float32Array)[center * 3 + k] =
            (input.array[plan.vertices[0] * 3 + k] +
              input.array[plan.vertices[1] * 3 + k] +
              input.array[plan.vertices[2] * 3 + k]) /
              3 +
            (name === "position" ? (k === 0 ? s.x : k === 2 ? s.z : 0) : 0);
      }
      for (let i = start; i < center; i++) {
        index[triangle++] = center;
        index[triangle++] = i;
        index[triangle++] = i + 1 === center ? start : i + 1;
      }
    }
    for (const name of surfaceAttributes) {
      const attribute = attributes[name];
      if (group.count)
        attribute.addUpdateRange(group.start * 3, group.count * 3);
      attribute.needsUpdate = true;
    }
    // Unused capacity must not influence culling. Compute bounds over live vertices.
    const position = attributes.position,
      box = group.bounds.makeEmpty();
    for (let i = group.start; i < vertex; i++) {
      box.min.x = Math.min(box.min.x, position.getX(i));
      box.min.y = Math.min(box.min.y, position.getY(i));
      box.min.z = Math.min(box.min.z, position.getZ(i));
      box.max.x = Math.max(box.max.x, position.getX(i));
      box.max.y = Math.max(box.max.y, position.getY(i));
      box.max.z = Math.max(box.max.z, position.getZ(i));
    }
    group.dirty = false;
    this.stats.updatedVertices += group.count;
  }
  private finishBuffers(): void {
    let triangles = 0,
      vertices = 0;
    const box = this.bounds.makeEmpty(),
      index = this.geometry.index;
    for (const group of this.groups.values()) {
      const count = (group.count - group.plans.length) * 3;
      if (this.indicesDirty && index)
        (index.array as Uint32Array).set(
          group.indices.subarray(0, count),
          triangles,
        );
      triangles += count;
      vertices += group.count;
      box.union(group.bounds);
    }
    if (this.indicesDirty && index) {
      index.clearUpdateRanges();
      if (triangles) index.addUpdateRange(0, triangles);
      index.needsUpdate = true;
    }
    this.indicesDirty = false;
    this.geometry.setDrawRange(0, triangles);
    this.geometry.boundingSphere = box.getBoundingSphere(
      this.geometry.boundingSphere ?? new THREE.Sphere(),
    );
    this.mesh.visible = triangles > 0;
    this.stats.vertices = vertices;
    this.stats.triangles = triangles / 3;
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.groups.clear();
    this.free.length = 0;
    this.morphs.clear();
    this.previousMorphs.clear();
    this.highWater = 0;
    this.loaded.clear();
    this.horizonDependencies.clear();
  }
}
