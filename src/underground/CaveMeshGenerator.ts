import { CaveField, CAVE_STEP } from "./CaveField";
import { caveTint } from "./CaveBiomeManager";
import type { CaveMeshData } from "./CaveTypes";
import { entranceWorld, entranceFloor } from "./CaveEntrance";
const corners = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [1, 1, 1],
    [0, 1, 1],
  ],
  tetrahedra = [
    [0, 5, 1, 6],
    [0, 1, 2, 6],
    [0, 2, 3, 6],
    [0, 3, 7, 6],
    [0, 7, 4, 6],
    [0, 4, 5, 6],
  ],
  edges = [
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [1, 3],
    [2, 3],
  ];
/** Sparse marching tetrahedra, indexed/welded at lattice edges. No dense world voxel buffer. */
export function generateCaveMesh(field: CaveField): CaveMeshData {
  const positions: number[] = [],
    indices: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    vertices = new Map<string, number>(),
    values = new Map<string, number>(),
    origin = field.network.origin;
  // Entrance air is sampled only inside a sparse rectangular footprint. Its edge
  // is not a rock face above ground. Clip every emitted triangle to the real
  // heightmap, rather than testing its centroid inside that same footprint.
  const depths: number[] = [],
    surfaceEdges = new Map<string, number>();
  const depth = (index: number) =>
    depths[index] ??
    (depths[index] =
      field.height(
        positions[index * 3] + origin[0],
        positions[index * 3 + 2] + origin[2],
      ) -
      (positions[index * 3 + 1] + origin[1]) -
      0.025);
  const surfaceVertex = (a: number, b: number) => {
    if (Math.abs(depth(a)) < 1e-9) return a;
    if (Math.abs(depth(b)) < 1e-9) return b;
    const key = a < b ? `${a}/${b}` : `${b}/${a}`,
      existing = surfaceEdges.get(key);
    if (existing !== undefined) return existing;
    // Keep the below-surface endpoint of a bisection, including on curved terrain.
    let inside = depth(a) >= 0 ? 0 : 1,
      outside = 1 - inside;
    for (let i = 0; i < 10; i++) {
      const t = (inside + outside) / 2,
        x = positions[a * 3] + (positions[b * 3] - positions[a * 3]) * t,
        y =
          positions[a * 3 + 1] +
          (positions[b * 3 + 1] - positions[a * 3 + 1]) * t,
        z =
          positions[a * 3 + 2] +
          (positions[b * 3 + 2] - positions[a * 3 + 2]) * t;
      if (field.height(x + origin[0], z + origin[2]) - (y + origin[1]) >= 0.025)
        inside = t;
      else outside = t;
    }
    const index = positions.length / 3;
    for (let k = 0; k < 3; k++) {
      positions.push(
        positions[a * 3 + k] +
          (positions[b * 3 + k] - positions[a * 3 + k]) * inside,
      );
      colors.push(
        colors[a * 3 + k] + (colors[b * 3 + k] - colors[a * 3 + k]) * inside,
      );
      normals.push(0);
    }
    surfaceEdges.set(key, index);
    return index;
  };
  const value = (x: number, y: number, z: number) => {
    const key = `${x},${y},${z}`;
    let d = values.get(key);
    if (d === undefined) {
      d = field.density(x, y, z);
      values.set(key, d);
    }
    return d;
  };
  const addTriangle = (
    a: number,
    b: number,
    c: number,
    nx: number,
    ny: number,
    nz: number,
  ) => {
    const ax = positions[b * 3] - positions[a * 3],
      ay = positions[b * 3 + 1] - positions[a * 3 + 1],
      az = positions[b * 3 + 2] - positions[a * 3 + 2],
      bx = positions[c * 3] - positions[a * 3],
      by = positions[c * 3 + 1] - positions[a * 3 + 1],
      bz = positions[c * 3 + 2] - positions[a * 3 + 2],
      cx = ay * bz - az * by,
      cy = az * bx - ax * bz,
      cz = ax * by - ay * bx;
    if (cx * cx + cy * cy + cz * cz < 1e-10) return;
    if (cx * nx + cy * ny + cz * nz < 0) {
      const t = b;
      b = c;
      c = t;
    }
    const input = [a, b, c],
      polygon: number[] = [];
    for (let i = 0; i < 3; i++) {
      const from = input[i],
        to = input[(i + 1) % 3],
        fromInside = depth(from) >= 0,
        toInside = depth(to) >= 0;
      if (fromInside) polygon.push(from);
      if (fromInside !== toInside) polygon.push(surfaceVertex(from, to));
    }
    for (let i = 1; i < polygon.length - 1; i++) {
      const p = polygon[0],
        q = polygon[i],
        r = polygon[i + 1],
        ux = positions[q * 3] - positions[p * 3],
        uy = positions[q * 3 + 1] - positions[p * 3 + 1],
        uz = positions[q * 3 + 2] - positions[p * 3 + 2],
        vx = positions[r * 3] - positions[p * 3],
        vy = positions[r * 3 + 1] - positions[p * 3 + 1],
        vz = positions[r * 3 + 2] - positions[p * 3 + 2];
      if (
        (uy * vz - uz * vy) ** 2 +
          (uz * vx - ux * vz) ** 2 +
          (ux * vy - uy * vx) ** 2 >
        1e-10
      )
        indices.push(p, q, r);
    }
  };
  for (const key of [...field.blocks.keys()].sort()) {
    const [blockX, blockY, blockZ] = key.split(",").map(Number);
    for (let iz = 0; iz < 8; iz++)
      for (let iy = 0; iy < 8; iy++)
        for (let ix = 0; ix < 8; ix++) {
          const points = corners.map(([dx, dy, dz]) => [
              (blockX * 8 + ix + dx) * CAVE_STEP,
              (blockY * 8 + iy + dy) * CAVE_STEP,
              (blockZ * 8 + iz + dz) * CAVE_STEP,
            ]),
            ds = points.map((p) => value(p[0], p[1], p[2]));
          if (ds.every((d) => d >= 0) || ds.every((d) => d < 0)) continue;
          for (const tet of tetrahedra) {
            const inside = tet.filter((i) => ds[i] < 0),
              outside = tet.filter((i) => ds[i] >= 0);
            if (!inside.length || !outside.length) continue;
            const direction = [0, 0, 0];
            for (const i of inside)
              for (let a = 0; a < 3; a++)
                direction[a] += points[i][a] / inside.length;
            for (const i of outside)
              for (let a = 0; a < 3; a++)
                direction[a] -= points[i][a] / outside.length;
            const polygon: number[] = [];
            for (const [ea, eb] of edges) {
              const a = tet[ea],
                b = tet[eb];
              if (ds[a] < 0 === ds[b] < 0) continue;
              const pa = points[a],
                pb = points[b],
                ka = pa.join(","),
                kb = pb.join(","),
                edge = ka < kb ? `${ka}/${kb}` : `${kb}/${ka}`;
              let index = vertices.get(edge);
              if (index === undefined) {
                const t = ds[a] / (ds[a] - ds[b]),
                  p = pa.map((v, k) => v + (pb[k] - v) * t);
                index = positions.length / 3;
                vertices.set(edge, index);
                positions.push(
                  p[0] - origin[0],
                  p[1] - origin[1],
                  p[2] - origin[2],
                );
                normals.push(0, 0, 0);
                const color = caveTint(
                    field.network.temperature,
                    field.network.entrances[0].position[1] - p[1],
                    field.network.geology,
                  ),
                  grain =
                    0.92 +
                    0.08 * Math.sin(p[0] * 0.61 + p[1] * 0.43 + p[2] * 0.37);
                colors.push(...color.map((c) => c * grain));
              }
              polygon.push(index);
            }
            if (polygon.length < 3) continue;
            const center = [0, 0, 0];
            for (const i of polygon)
              for (let k = 0; k < 3; k++)
                center[k] += positions[i * 3 + k] / polygon.length;
            const length = Math.hypot(...direction),
              n = direction.map((v) => v / length),
              axis = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0],
              u = [
                n[1] * axis[2] - n[2] * axis[1],
                n[2] * axis[0] - n[0] * axis[2],
                n[0] * axis[1] - n[1] * axis[0],
              ],
              v = [
                n[1] * u[2] - n[2] * u[1],
                n[2] * u[0] - n[0] * u[2],
                n[0] * u[1] - n[1] * u[0],
              ];
            const angle = (i: number) => {
              const p = [
                positions[i * 3] - center[0],
                positions[i * 3 + 1] - center[1],
                positions[i * 3 + 2] - center[2],
              ];
              return Math.atan2(
                p[0] * v[0] + p[1] * v[1] + p[2] * v[2],
                p[0] * u[0] + p[1] * u[1] + p[2] * u[2],
              );
            };
            polygon.sort((a, b) => angle(a) - angle(b));
            for (let i = 1; i < polygon.length - 1; i++)
              addTriangle(
                polygon[0],
                polygon[i],
                polygon[i + 1],
                n[0],
                n[1],
                n[2],
              );
          }
        }
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3,
      ab = [
        positions[b] - positions[a],
        positions[b + 1] - positions[a + 1],
        positions[b + 2] - positions[a + 2],
      ],
      ac = [
        positions[c] - positions[a],
        positions[c + 1] - positions[a + 1],
        positions[c + 2] - positions[a + 2],
      ],
      n = [
        ab[1] * ac[2] - ab[2] * ac[1],
        ab[2] * ac[0] - ab[0] * ac[2],
        ab[0] * ac[1] - ab[1] * ac[0],
      ];
    for (const index of [a, b, c])
      for (let k = 0; k < 3; k++) normals[index + k] += n[k];
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= l;
    normals[i + 1] /= l;
    normals[i + 2] /= l;
  }
  // Surface-gradient normals remain correct at union seams and high-curvature tetrahedra.
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] + origin[0],
      y = positions[i + 1] + origin[1],
      z = positions[i + 2] + origin[2],
      e = 0.08,
      nx = field.density(x - e, y, z) - field.density(x + e, y, z),
      ny = field.density(x, y - e, z) - field.density(x, y + e, z),
      nz = field.density(x, y, z - e) - field.density(x, y, z + e),
      l = Math.hypot(nx, ny, nz);
    if (l > 1e-8) {
      normals[i] = nx / l;
      normals[i + 1] = ny / l;
      normals[i + 2] = nz / l;
    }
  }
  const remap = new Map<number, number>(),
    compactPositions: number[] = [],
    compactNormals: number[] = [],
    compactColors: number[] = [],
    compactIndices = new Uint32Array(indices.length);
  for (let j = 0; j < indices.length; j++) {
    const old = indices[j];
    let index = remap.get(old);
    if (index === undefined) {
      index = remap.size;
      remap.set(old, index);
      for (let k = 0; k < 3; k++) {
        compactPositions.push(positions[old * 3 + k]);
        compactNormals.push(normals[old * 3 + k]);
        compactColors.push(colors[old * 3 + k]);
      }
    }
    compactIndices[j] = index;
  }
  const entryGlow = new Float32Array(compactPositions.length / 3);
  for (let i = 0; i < entryGlow.length; i++) {
    const x = compactPositions[i * 3] + origin[0],
      y = compactPositions[i * 3 + 1] + origin[1],
      z = compactPositions[i * 3 + 2] + origin[2];
    let glow = 0;
    for (const e of field.network.entrances) {
      const p = entranceWorld(e, e.profile ? 3 : 12),
        h = e.profile ? entranceFloor(e, 3) + 3 : e.position[1];
      glow = Math.max(
        glow,
        Math.max(
          0,
          1 - Math.hypot(x - p[0], y - h, z - p[1]) / (e.profile ? 24 : 32),
        ),
      );
    }
    entryGlow[i] = glow * glow;
  }
  return {
    entryGlow,
    positions: new Float32Array(compactPositions),
    normals: new Float32Array(compactNormals),
    colors: new Float32Array(compactColors),
    indices: compactIndices,
  };
}
