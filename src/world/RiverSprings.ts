import { seededRandom } from "../utils/SeededRandom";
import type { ContinentalGenerator } from "./ContinentalGenerator";
import { RiverHydrology } from "./RiverHydrology";

export interface SpringRockGeometry {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}
export interface RiverSpring {
  id: string;
  x: number;
  y: number;
  z: number;
  width: number;
  direction: [number, number];
  style: "rock-fissure" | "boulder-spring";
  rocks: SpringRockGeometry;
  flowPositions: Float32Array;
  flowAttributes: Float32Array;
}

const golden = (1 + Math.sqrt(5)) / 2,
  norm = Math.hypot(1, golden);
const ico = [
  [-1, golden, 0],
  [1, golden, 0],
  [-1, -golden, 0],
  [1, -golden, 0],
  [0, -1, golden],
  [0, 1, golden],
  [0, -1, -golden],
  [0, 1, -golden],
  [golden, 0, -1],
  [golden, 0, 1],
  [-golden, 0, -1],
  [-golden, 0, 1],
];
const faces = [
  0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2,
  10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4,
  11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
];

/** Immutable source rocks use the same buffers for rendering and Rapier. They
 * are geological scenery, not respawning harvestable resource nodes. */
export function riverSprings(
  g: ContinentalGenerator,
  cx: number,
  cz: number,
): RiverSpring[] {
  if (g.config.waterVersion !== 5 || !(g.hydrology instanceof RiverHydrology))
    return [];
  const h = g.hydrology,
    size = g.config.chunkSize,
    result: RiverSpring[] = [];
  for (
    let gz = Math.ceil((cz * size) / h.spacing);
    gz * h.spacing < (cz + 1) * size;
    gz++
  )
    for (
      let gx = Math.ceil((cx * size) / h.spacing);
      gx * h.spacing < (cx + 1) * size;
      gx++
    ) {
      const r = h.feature(gx, gz).river;
      if (!r || !h.isHeadwater(r)) continue;
      const p = h.profile(r, r.ax, r.az),
        water = g.waterPoint(p.x, p.z);
      if (
        !water.river ||
        water.shore > 0 ||
        Math.abs(water.level - p.level) > 0.2 ||
        water.level - water.height < 0.025
      )
        continue;
      const random = seededRandom(`${g.config.seed}:spring:${gx},${gz}`);
      const positions: number[] = [],
        normals: number[] = [],
        colors: number[] = [],
        indices: number[] = [];
      const width = p.width,
        half = width / 2,
        forward: [number, number] = [p.vx, p.vz],
        right: [number, number] = [-p.vz, p.vx];
      const world = (side: number, along: number) => [
        p.x + right[0] * side + forward[0] * along,
        p.z + right[1] * side + forward[1] * along,
      ];
      const rock = (
        side: number,
        along: number,
        rx: number,
        ry: number,
        rz: number,
        y?: number,
        cross = false,
      ) => {
        const [x, z] = world(side, along),
          bottom = g.waterPoint(x, z).height;
        const cy = y ?? Math.max(p.level + 0.1, bottom + ry * 0.45),
          yaw = cross
            ? Math.atan2(-right[1], right[0]) + (random() - 0.5) * 0.2
            : random() * Math.PI * 2,
          roll = (random() - 0.5) * 0.5;
        const transformed = ico.map((v) => {
          const grain = 0.84 + random() * 0.3;
          const ax = (v[0] / norm) * rx * grain,
            ay = (v[1] / norm) * ry * grain,
            az = (v[2] / norm) * rz * grain;
          const tx = ax * Math.cos(roll) - ay * Math.sin(roll),
            ty = ax * Math.sin(roll) + ay * Math.cos(roll);
          return [
            x - cx * size + tx * Math.cos(yaw) + az * Math.sin(yaw),
            cy + ty,
            z - cz * size - tx * Math.sin(yaw) + az * Math.cos(yaw),
          ];
        });
        const tint = 0.27 + random() * 0.1;
        for (let i = 0; i < faces.length; i += 3) {
          const a = transformed[faces[i]],
            b = transformed[faces[i + 1]],
            c = transformed[faces[i + 2]];
          const ux = b[0] - a[0],
            uy = b[1] - a[1],
            uz = b[2] - a[2],
            vx = c[0] - a[0],
            vy = c[1] - a[1],
            vz = c[2] - a[2];
          const nx = uy * vz - uz * vy,
            ny = uz * vx - ux * vz,
            nz = ux * vy - uy * vx,
            inv = 1 / Math.hypot(nx, ny, nz);
          for (const v of [a, b, c]) {
            indices.push(positions.length / 3);
            positions.push(...v);
            normals.push(nx * inv, ny * inv, nz * inv);
            const moss = ny * inv > 0.3 ? 0.07 : 0;
            colors.push(tint * 0.95, tint + moss, tint * 0.9);
          }
        }
      };
      const style = random() < 0.5 ? "rock-fissure" : "boulder-spring";
      const mouth = Math.max(0.65, half * 0.35),
        along = -half * 0.25;
      rock(
        -mouth - 1,
        along,
        1.3 + random() * 0.55,
        1.5 + random() * 0.7,
        1.2 + random() * 0.5,
      );
      rock(
        mouth + 1,
        along + 0.3,
        1.4 + random() * 0.5,
        1.6 + random() * 0.6,
        1.2 + random() * 0.7,
      );
      // An actual gap beneath the lintel: no opaque black plane across the water.
      rock(
        (random() - 0.5) * 0.55,
        along - 0.65,
        mouth + 1.45,
        0.9 + random() * 0.3,
        1.1 + random() * 0.5,
        p.level + 2.05,
        true,
      );
      rock(
        (random() - 0.5) * half,
        -half - 1,
        half * 0.85 + 1,
        1.9 + random(),
        1.5 + random(),
        p.level + 1.1,
      );
      for (let i = 0; i < 4; i++) {
        const side = (i % 2 ? 1 : -1) * (mouth + 1.4 + random() * 1.5);
        rock(
          side,
          -1 - random() * 2.4,
          0.45 + random() * 0.75,
          0.5 + random() * 0.7,
          0.6 + random() * 0.9,
        );
      }
      if (style === "boulder-spring")
        rock(-mouth * 0.6, -half * 0.65, 1.1, 1.2, 1.2, p.level + 1.8);
      const flowPositions: number[] = [],
        flowAttributes: number[] = [];
      const reachLength = Math.hypot(r.bx - r.ax, r.bz - r.az),
        slices: number[][] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6,
          center = h.centerAt(r, (t * Math.min(4, half * 1.4)) / reachLength);
        const s = g.waterPoint(center.x, center.z),
          profile = h.profile(r, center.x, center.z);
        if (s.shore > 0 || s.level - s.height < 0.025) break;
        const spread =
            mouth *
            (0.22 + 0.6 * t) *
            (1 + 0.12 * Math.sin(t * 11 + p.x * 0.17 + p.z * 0.09)),
          y = s.level + 0.035 + 0.19 * (1 - t) ** 2;
        slices.push([
          center.x - cx * size - profile.vz * spread,
          y,
          center.z - cz * size + profile.vx * spread,
          center.x - cx * size + profile.vz * spread,
          y,
          center.z - cz * size - profile.vx * spread,
          profile.vx * profile.speed,
          profile.vz * profile.speed,
        ]);
      }
      for (let i = 0; i < slices.length - 1; i++)
        for (const [row, offset] of [
          [i, 0],
          [i + 1, 0],
          [i, 3],
          [i, 3],
          [i + 1, 0],
          [i + 1, 3],
        ]) {
          const s = slices[row];
          flowPositions.push(...s.slice(offset, offset + 3));
          flowAttributes.push(
            s[6],
            s[7],
            0.08 + 0.9 * (row / Math.max(1, slices.length - 1)) ** 2,
          );
        }
      result.push({
        id: `spring5:${g.config.seed}:${gx},${gz}`,
        x: p.x,
        y: p.level,
        z: p.z,
        width,
        direction: forward,
        style,
        rocks: {
          positions: new Float32Array(positions),
          normals: new Float32Array(normals),
          colors: new Float32Array(colors),
          indices: new Uint32Array(indices),
        },
        flowPositions: new Float32Array(flowPositions),
        flowAttributes: new Float32Array(flowAttributes),
      });
    }
  return result;
}
