import * as THREE from "three/webgpu";
import type { CaveNetwork } from "./CaveTypes";
import { entranceTunnelBounds } from "./CaveEntrance";

/** Conservative void bounds; the actual cave shell hides the margin behind rock. */
export interface CaveSkirtCut {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
}
export function caveSkirtCuts(networks: Iterable<CaveNetwork>): CaveSkirtCut[] {
  const cuts: CaveSkirtCut[] = [];
  for (const n of networks) {
    for (const p of n.primitives) {
      const r = p.radius + 0.75;
      cuts.push({
        x0: Math.min(p.a[0], p.b[0]) - r,
        x1: Math.max(p.a[0], p.b[0]) + r,
        z0: Math.min(p.a[2], p.b[2]) - r,
        z1: Math.max(p.a[2], p.b[2]) + r,
        y0: Math.min(p.a[1], p.b[1]) - r * p.scale - 0.5,
        y1: Math.max(p.a[1], p.b[1]) + r * p.scale + 0.5,
      });
    }
    for (const e of n.entrances) {
      const b = e.profile
        ? entranceTunnelBounds(e)
        : {
            x0: e.position[0] - 4,
            x1: e.position[0] + e.length + 4,
            z0: e.position[2] - e.width / 2 - 4,
            z1: e.position[2] + e.width / 2 + 4,
          };
      cuts.push({
        ...b,
        y0: e.position[1] - e.drop - 16,
        y1: e.position[1] + 16,
      });
    }
  }
  return cuts;
}
interface Source {
  attributes: Record<string, THREE.BufferAttribute>;
  skirts: Uint32Array;
  cuts: readonly CaveSkirtCut[] | null;
  surface: Uint32Array | null;
  modified: boolean;
}
const sources = new WeakMap<THREE.BufferGeometry, Source>();
export function resetCaveSkirts(geometry: THREE.BufferGeometry): void {
  sources.delete(geometry);
}
/** Cut holes only in visual LOD skirts. The surface and physics indices stay intact. */
export function cutCaveSkirts(
  geometry: THREE.BufferGeometry,
  surface: Uint32Array,
  cx: number,
  cz: number,
  size: number,
  cuts: readonly CaveSkirtCut[],
): void {
  let source = sources.get(geometry);
  if (!source) {
    if (!cuts.length) return;
    source = {
      attributes: { ...geometry.attributes } as Record<
        string,
        THREE.BufferAttribute
      >,
      skirts: new Uint32Array(
        (geometry.index!.array as Uint32Array).slice(surface.length),
      ),
      cuts: null,
      surface: null,
      modified: false,
    };
    sources.set(geometry, source);
  }
  if (source.cuts === cuts && source.surface === surface) return;
  const nearby = cuts.filter(
      (c) =>
        c.x1 >= cx * size &&
        c.x0 <= (cx + 1) * size &&
        c.z1 >= cz * size &&
        c.z0 <= (cz + 1) * size,
    ),
    p = source.attributes.position.array,
    extra = new Map<string, number[]>(),
    index = Array.from(surface),
    count = source.attributes.position.count;
  for (const name of Object.keys(source.attributes)) extra.set(name, []);
  let vertices = 0,
    modified = false;
  const emitVertex = (a: number, b: number, u: number, y: number) => {
    const id = count + vertices++;
    for (const [name, attribute] of Object.entries(source!.attributes)) {
      const values = extra.get(name)!,
        array = attribute.array;
      for (let k = 0; k < attribute.itemSize; k++)
        values.push(
          name === "position" && k === 1
            ? y
            : array[a * attribute.itemSize + k] +
                (array[b * attribute.itemSize + k] -
                  array[a * attribute.itemSize + k]) *
                  u,
        );
    }
    return id;
  };
  for (let i = 0; i < source.skirts.length; i += 6) {
    const a: number = source.skirts[i],
      b = source.skirts[i + 1],
      bottomA = source.skirts[i + 2],
      bottomB = source.skirts[i + 4],
      ax = p[a * 3] + cx * size,
      az = p[a * 3 + 2] + cz * size,
      bx = p[b * 3] + cx * size,
      bz = p[b * 3 + 2] + cz * size,
      topA: number = p[a * 3 + 1],
      topB = p[b * 3 + 1],
      lowA = p[bottomA * 3 + 1],
      lowB = p[bottomB * 3 + 1],
      alongX = Math.abs(bx - ax) > Math.abs(bz - az),
      start = alongX ? ax : az,
      end = alongX ? bx : bz,
      span = end - start;
    const rectangles: {
      from: number;
      to: number;
      low: number;
      high: number;
    }[] = [];
    for (const c of nearby) {
      if (Math.max(topA, topB) < c.y0 || Math.min(lowA, lowB) > c.y1) continue;
      if (alongX ? az < c.z0 || az > c.z1 : ax < c.x0 || ax > c.x1) continue;
      const u0 = ((alongX ? c.x0 : c.z0) - start) / span,
        u1 = ((alongX ? c.x1 : c.z1) - start) / span,
        from = Math.max(0, Math.min(u0, u1)),
        to = Math.min(1, Math.max(u0, u1));
      if (to > from + 1e-7)
        rectangles.push({ from, to, low: c.y0, high: c.y1 });
    }
    if (!rectangles.length) {
      for (let j = 0; j < 6; j++) index.push(source.skirts[i + j]);
      continue;
    }
    modified = true;
    const stops = [
        ...new Set([0, 1, ...rectangles.flatMap((r) => [r.from, r.to])]),
      ].sort((a, b) => a - b),
      bottom = Math.min(lowA, lowB),
      top = Math.max(topA, topB);
    for (let s = 1; s < stops.length; s++) {
      const from = stops[s - 1],
        to = stops[s],
        mid = (from + to) / 2,
        holes = rectangles
          .filter((r) => mid >= r.from && mid <= r.to)
          .sort((a, b) => a.low - b.low),
        bands: [number, number][] = [];
      let floor = bottom;
      for (const h of holes) {
        if (h.high <= floor) continue;
        if (h.low > floor) bands.push([floor, Math.min(top, h.low)]);
        floor = Math.max(floor, h.high);
        if (floor >= top) break;
      }
      if (floor < top) bands.push([floor, top]);
      for (const [lo, hi] of bands) {
        if (hi - lo < 1e-6) continue;
        let polygon: { u: number; y: number }[] = [
          { u: from, y: topA + (topB - topA) * from },
          { u: to, y: topA + (topB - topA) * to },
          { u: to, y: lowA + (lowB - lowA) * to },
          { u: from, y: lowA + (lowB - lowA) * from },
        ];
        for (const [height, above] of [
          [lo, true],
          [hi, false],
        ] as const) {
          const clipped: { u: number; y: number }[] = [];
          for (let j = 0; j < polygon.length; j++) {
            const a = polygon[j],
              b = polygon[(j + 1) % polygon.length],
              inside = above ? a.y >= height : a.y <= height,
              next = above ? b.y >= height : b.y <= height;
            if (inside) clipped.push(a);
            if (inside !== next) {
              const t = (height - a.y) / (b.y - a.y);
              clipped.push({ u: a.u + (b.u - a.u) * t, y: height });
            }
          }
          polygon = clipped;
        }
        if (polygon.length < 3) continue;
        const ids = polygon.map((v) => emitVertex(a, b, v.u, v.y));
        for (let j = 1; j < ids.length - 1; j++) {
          const x = polygon[j].u - polygon[0].u,
            y = polygon[j].y - polygon[0].y,
            z = polygon[j + 1].u - polygon[0].u,
            w = polygon[j + 1].y - polygon[0].y;
          if (Math.abs(x * w - y * z) > 1e-8)
            index.push(ids[0], ids[j], ids[j + 1]);
        }
      }
    }
  }
  if (!modified && !source.modified) {
    source.cuts = cuts;
    source.surface = surface;
    return;
  }
  // Release the old GPU attributes/index before replacing their buffers. The
  // geometry object remains attached and Three initializes it again on demand.
  geometry.dispose();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const values = extra.get(name)!;
    if (!modified || !values.length) {
      geometry.setAttribute(name, attribute);
      continue;
    }
    const array = new Float32Array(attribute.array.length + values.length);
    array.set(attribute.array);
    array.set(values, attribute.array.length);
    geometry.setAttribute(
      name,
      new THREE.BufferAttribute(
        array,
        attribute.itemSize,
        attribute.normalized,
      ),
    );
  }
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
  geometry.computeBoundingSphere();
  source.cuts = cuts;
  source.surface = surface;
  source.modified = modified;
}
