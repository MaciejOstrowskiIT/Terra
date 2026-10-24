import type * as THREE from "three/webgpu";
import type { ChunkData } from "./types";
/** Short, capped visual LOD transition. Never used inside the active collision neighborhood. */
export class TerrainMorph {
  private from: Float32Array | null = null;
  private target: Float32Array | null = null;
  private started = 0;
  constructor(private geometry: THREE.BufferGeometry) {}
  get active(): boolean {
    return this.target !== null;
  }
  begin(previous: ChunkData, current: ChunkData, size: number): void {
    // A local cave rim is already synchronized with its collider and must not morph closed.
    if (previous.entranceRevision || current.entranceRevision) return;
    const attribute = this.geometry.getAttribute("position"),
      n = Math.round(Math.sqrt(previous.positions.length / 3)) - 1,
      ownN = Math.round(Math.sqrt(current.positions.length / 3)) - 1;
    const sample = (
      data: ChunkData,
      segments: number,
      x: number,
      z: number,
    ) => {
      const u = Math.max(0, Math.min(segments, (x / size) * segments)),
        v = Math.max(0, Math.min(segments, (z / size) * segments)),
        ix = Math.min(segments - 1, Math.floor(u)),
        iz = Math.min(segments - 1, Math.floor(v)),
        fx = u - ix,
        fz = v - iz,
        a = iz * (segments + 1) + ix,
        h = (i: number) => data.positions[i * 3 + 1];
      return fx + fz <= 1
        ? h(a) + (h(a + 1) - h(a)) * fx + (h(a + segments + 1) - h(a)) * fz
        : h(a + segments + 2) +
            (h(a + segments + 1) - h(a + segments + 2)) * (1 - fx) +
            (h(a + 1) - h(a + segments + 2)) * (1 - fz);
    };
    this.from = new Float32Array(attribute.count);
    this.target = new Float32Array(attribute.count);
    for (let i = 0; i < attribute.count; i++) {
      const x = attribute.getX(i),
        z = attribute.getZ(i),
        target = attribute.getY(i),
        offset = target - sample(current, ownN, x, z);
      // Shared LOD edges remain anchored; the transition strip follows these
      // vertices while only the interior morphs. Equal-LOD neighbors cannot tear.
      this.from[i] =
        x === 0 || z === 0 || x === size || z === size
          ? target
          : sample(previous, n, x, z) + offset;
      this.target[i] = target;
      attribute.setY(i, this.from[i]);
    }
    this.started = performance.now();
    attribute.needsUpdate = true;
  }
  update(force = false): void {
    if (!this.target || !this.from) return;
    const t = force ? 1 : Math.min(1, (performance.now() - this.started) / 350),
      blend = t * t * (3 - 2 * t),
      attribute = this.geometry.getAttribute("position");
    for (let i = 0; i < this.target.length; i++)
      attribute.setY(i, this.from[i] + (this.target[i] - this.from[i]) * blend);
    attribute.needsUpdate = true;
    if (t === 1) {
      this.target = null;
      this.from = null;
    }
  }
}
