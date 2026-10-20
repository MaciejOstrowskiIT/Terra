import type { ChunkData } from "../world/types";
import type { CaveEntrance } from "./CaveTypes";
import { entranceContains } from "./CaveField";
import {
  entranceBounds,
  entranceDistance,
  entranceElevation,
  entranceSurfaceHeight,
} from "./CaveEntrance";
import { entranceRockWeight } from "./EntranceAppearance";
/** Triangle removal is shared by the visible heightmap and its Rapier collider. */
export function cutCaveEntrances(
  data: ChunkData,
  cx: number,
  cz: number,
  size: number,
  entrances: readonly CaveEntrance[],
  original = data.indices,
): Uint32Array {
  const nearby = entrances.filter(
    (e) =>
      e.position[0] <= (cx + 1) * size &&
      e.position[0] + e.length >= cx * size &&
      Math.abs(e.position[2] - (cz + 0.5) * size) < size / 2 + e.width / 2,
  );
  if (!nearby.length) return original;
  const indices: number[] = [],
    p = data.positions;
  for (let i = 0; i < original.length; i += 3) {
    const a = original[i] * 3,
      b = original[i + 1] * 3,
      c = original[i + 2] * 3,
      x = cx * size + (p[a] + p[b] + p[c]) / 3,
      z = cz * size + (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
    if (!nearby.some((e) => entranceContains(e, x, z)))
      indices.push(original[i], original[i + 1], original[i + 2]);
  }
  return new Uint32Array(indices);
}

interface SurfaceSource {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  biomeColors?: Float32Array;
  indices: Uint32Array;
  gridResolution?: number;
}
const originals = new WeakMap<ChunkData, SurfaceSource>();
const overlaps = (e: CaveEntrance, cx: number, cz: number, size: number) => {
  const b = entranceBounds(e);
  return (
    b.x0 <= (cx + 1) * size &&
    b.x1 >= cx * size &&
    b.z0 <= (cz + 1) * size &&
    b.z1 >= cz * size
  );
};
/** Reconstruct only the small entrance patch. Visible terrain and Rapier share all buffers. */
export function rebuildEntranceSurface(
  data: ChunkData,
  cx: number,
  cz: number,
  size: number,
  entrances: readonly CaveEntrance[],
  height: (x: number, z: number) => number,
): boolean {
  const nearby = entrances.filter((e) => overlaps(e, cx, cz, size)),
    revision = nearby
      .map((e) => e.id + ":" + JSON.stringify(e.profile ?? null))
      .join("|");
  if ((data.entranceRevision ?? "") === revision) return false;
  let source = originals.get(data);
  if (!source) {
    if (!nearby.length) return false;
    source = {
      positions: data.positions,
      normals: data.normals,
      colors: data.colors,
      biomeColors: data.biomeColors,
      indices: data.indices,
      gridResolution: data.gridResolution,
    };
    originals.set(data, source);
  }
  Object.assign(data, source);
  data.entranceRevision = revision || undefined;
  if (!nearby.length) return true;
  const profiles = nearby.filter((e) => e.profile),
    legacy = nearby.filter((e) => !e.profile);
  if (!profiles.length) {
    data.indices = cutCaveEntrances(data, cx, cz, size, legacy, source.indices);
    return true;
  }
  const n =
    source.gridResolution ??
    Math.round(Math.sqrt(source.positions.length / 3)) - 1;
  data.gridResolution = n;
  const positions = Array.from(source.positions),
    normals = Array.from(source.normals),
    colors = Array.from(source.colors),
    biomes = Array.from(source.biomeColors ?? source.colors),
    indices: number[] = [],
    cache = new Map<string, number>();
  const surface = (x: number, z: number) =>
    entranceSurfaceHeight(profiles, x, z, height(x, z));
  const rock = profiles[0].profile!.rockTint;
  const tint = (x: number, z: number) =>
    profiles.reduce((v, e) => Math.max(v, entranceRockWeight(e, x, z)), 0);
  const setVertex = (
    id: number,
    x: number,
    z: number,
    baseColor: number[],
    baseBiome: number[],
    baseHeight?: number,
  ) => {
    const blend = tint(x, z),
      raised = profiles.some((e) => entranceElevation(e, x, z) > 0),
      y = !raised && baseHeight !== undefined ? baseHeight : surface(x, z),
      nx = surface(x - 0.25, z) - surface(x + 0.25, z),
      nz = surface(x, z - 0.25) - surface(x, z + 0.25),
      length = Math.hypot(nx, 0.5, nz),
      grain = 0.88 + 0.12 * Math.sin(x * 0.31 + z * 0.23);
    positions[id * 3] = x - cx * size;
    positions[id * 3 + 1] = y;
    positions[id * 3 + 2] = z - cz * size;
    for (let k = 0; k < 3; k++) {
      normals[id * 3 + k] = [nx, 0.5, nz][k] / length;
      colors[id * 3 + k] = baseColor[k] * (1 - blend) + rock[k] * grain * blend;
      biomes[id * 3 + k] = baseBiome[k];
    }
  };
  // Original border vertices remain in their original order, including at chunk seams.
  for (let i = 0; i < source.positions.length / 3; i++) {
    const x = source.positions[i * 3] + cx * size,
      z = source.positions[i * 3 + 2] + cz * size;
    cache.set(`${x.toFixed(6)},${z.toFixed(6)}`, i);
    if (
      profiles.some((e) => {
        const b = entranceBounds(e);
        return x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;
      })
    )
      setVertex(
        i,
        x,
        z,
        Array.from(source.colors.slice(i * 3, i * 3 + 3)),
        Array.from(
          (source.biomeColors ?? source.colors).slice(i * 3, i * 3 + 3),
        ),
      );
  }
  const vertex = (x: number, z: number, a: number, b: number, c: number) => {
    const key = `${x.toFixed(6)},${z.toFixed(6)}`,
      old = cache.get(key);
    if (old !== undefined) return old;
    const p = source!.positions,
      ax = p[a * 3] + cx * size,
      az = p[a * 3 + 2] + cz * size,
      bx = p[b * 3] + cx * size,
      bz = p[b * 3 + 2] + cz * size,
      dx = p[c * 3] + cx * size,
      dz = p[c * 3 + 2] + cz * size,
      den = (bz - dz) * (ax - dx) + (dx - bx) * (az - dz),
      wa = ((bz - dz) * (x - dx) + (dx - bx) * (z - dz)) / den,
      wb = ((dz - az) * (x - dx) + (ax - dx) * (z - dz)) / den,
      wc = 1 - wa - wb;
    const interpolate = (values: Float32Array) =>
        [0, 1, 2].map(
          (k) =>
            values[a * 3 + k] * wa +
            values[b * 3 + k] * wb +
            values[c * 3 + k] * wc,
        ),
      id = positions.length / 3;
    setVertex(
      id,
      x,
      z,
      interpolate(source!.colors),
      interpolate(source!.biomeColors ?? source!.colors),
      p[a * 3 + 1] * wa + p[b * 3 + 1] * wb + p[c * 3 + 1] * wc,
    );
    cache.set(key, id);
    return id;
  };
  const distance = (id: number) => {
    const x = positions[id * 3] + cx * size,
      z = positions[id * 3 + 2] + cz * size,
      y = positions[id * 3 + 1];
    return (
      Math.min(...profiles.map((e) => entranceDistance(e, x, y, z))) + 0.12
    );
  };
  const emit = (triangle: number[], a: number, b: number, c: number) => {
    if (
      legacy.some((e) =>
        entranceContains(
          e,
          cx * size + triangle.reduce((v, i) => v + positions[i * 3], 0) / 3,
          cz * size +
            triangle.reduce((v, i) => v + positions[i * 3 + 2], 0) / 3,
        ),
      )
    )
      return;
    const polygon: number[] = [];
    for (let i = 0; i < 3; i++) {
      const from = triangle[i],
        to = triangle[(i + 1) % 3],
        da = distance(from),
        db = distance(to),
        inside = da >= 0,
        next = db >= 0;
      if (inside) polygon.push(from);
      if (inside !== next) {
        let lo = 0,
          hi = 1;
        const x0 = positions[from * 3] + cx * size,
          z0 = positions[from * 3 + 2] + cz * size,
          x1 = positions[to * 3] + cx * size,
          z1 = positions[to * 3 + 2] + cz * size;
        for (let j = 0; j < 14; j++) {
          const t = (lo + hi) / 2,
            x = x0 + (x1 - x0) * t,
            z = z0 + (z1 - z0) * t,
            d =
              Math.min(
                ...profiles.map((e) =>
                  entranceDistance(e, x, surface(x, z), z),
                ),
              ) + 0.12;
          if (d >= 0 === inside) lo = t;
          else hi = t;
        }
        const t = (lo + hi) / 2;
        polygon.push(vertex(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, a, b, c));
      }
    }
    for (let i = 1; i < polygon.length - 1; i++) {
      const p = polygon[0],
        q = polygon[i],
        r = polygon[i + 1],
        area =
          (positions[q * 3] - positions[p * 3]) *
            (positions[r * 3 + 2] - positions[p * 3 + 2]) -
          (positions[q * 3 + 2] - positions[p * 3 + 2]) *
            (positions[r * 3] - positions[p * 3]);
      if (Math.abs(area) > 1e-8) indices.push(p, q, r);
    }
  };
  const refine = (
    a: number,
    b: number,
    c: number,
    depth: number,
    oa = a,
    ob = b,
    oc = c,
  ) => {
    const p = positions,
      edge = (i: number, j: number) =>
        Math.hypot(p[i * 3] - p[j * 3], p[i * 3 + 2] - p[j * 3 + 2]);
    if (depth < 6 && Math.max(edge(a, b), edge(b, c), edge(c, a)) > 3) {
      const midpoint = (i: number, j: number) =>
          vertex(
            (p[i * 3] + p[j * 3]) / 2 + cx * size,
            (p[i * 3 + 2] + p[j * 3 + 2]) / 2 + cz * size,
            oa,
            ob,
            oc,
          ),
        ab = midpoint(a, b),
        bc = midpoint(b, c),
        ca = midpoint(c, a);
      refine(a, ab, ca, depth + 1, oa, ob, oc);
      refine(ab, b, bc, depth + 1, oa, ob, oc);
      refine(ca, bc, c, depth + 1, oa, ob, oc);
      refine(ab, bc, ca, depth + 1, oa, ob, oc);
    } else emit([a, b, c], oa, ob, oc);
  };
  for (let i = 0; i < source.indices.length; i += 3) {
    const a = source.indices[i],
      b = source.indices[i + 1],
      c = source.indices[i + 2],
      xs = [a, b, c].map((j) => source!.positions[j * 3] + cx * size),
      zs = [a, b, c].map((j) => source!.positions[j * 3 + 2] + cz * size);
    if (
      profiles.some((e) => {
        const bounds = entranceBounds(e);
        return (
          Math.max(...xs) >= bounds.x0 &&
          Math.min(...xs) <= bounds.x1 &&
          Math.max(...zs) >= bounds.z0 &&
          Math.min(...zs) <= bounds.z1
        );
      })
    )
      refine(a, b, c, 0);
    else indices.push(a, b, c);
  }
  // Flat normals only on raised rock faces. Preserve the world's existing material
  // and smooth vegetation/soil shading without introducing another draw call.
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2],
      x =
        (positions[a * 3] + positions[b * 3] + positions[c * 3]) / 3 +
        cx * size,
      z =
        (positions[a * 3 + 2] + positions[b * 3 + 2] + positions[c * 3 + 2]) /
          3 +
        cz * size;
    if (tint(x, z) < 0.12) continue;
    const ux = positions[b * 3] - positions[a * 3],
      uy = positions[b * 3 + 1] - positions[a * 3 + 1],
      uz = positions[b * 3 + 2] - positions[a * 3 + 2],
      vx = positions[c * 3] - positions[a * 3],
      vy = positions[c * 3 + 1] - positions[a * 3 + 1],
      vz = positions[c * 3 + 2] - positions[a * 3 + 2],
      nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx,
      l = Math.hypot(nx, ny, nz) || 1;
    for (let j = 0; j < 3; j++) {
      const old = indices[i + j],
        id = positions.length / 3;
      for (let k = 0; k < 3; k++) {
        positions.push(positions[old * 3 + k]);
        colors.push(colors[old * 3 + k]);
        biomes.push(biomes[old * 3 + k]);
        normals.push([nx, ny, nz][k] / l);
      }
      indices[i + j] = id;
    }
  }
  data.positions = new Float32Array(positions);
  data.normals = new Float32Array(normals);
  data.colors = new Float32Array(colors);
  data.biomeColors = new Float32Array(biomes);
  data.indices = new Uint32Array(indices);
  return true;
}
