import { Worker } from "node:worker_threads";
import type { WorldConfig, ChunkData } from "../src/world/types";
import { TerrainPhysicsManager } from "../src/physics/TerrainPhysicsManager";
import type { PhysicsWorld } from "../src/physics/PhysicsWorld";
export class TerrainStreaming {
  readonly collision: TerrainPhysicsManager;
  readonly chunks = new Map<string, ChunkData>();
  private pending = new Map<
    string,
    { resolve: () => void; reject: (e: Error) => void; promise: Promise<void> }
  >();
  private wanted = new Set<string>();
  private worker: Worker;
  private failure?: Error;
  constructor(
    physics: PhysicsWorld,
    private config: WorldConfig,
    removed: (id: string) => boolean,
  ) {
    this.collision = new TerrainPhysicsManager(physics, config, removed);
    const path = import.meta.url.endsWith(".ts")
      ? "../dist-server/terrain-worker.mjs"
      : "./terrain-worker.mjs";
    this.worker = new Worker(new URL(path, import.meta.url), {
      workerData: config,
    });
    this.worker.on(
      "message",
      (r: { x: number; z: number; data: ChunkData; error?: string }) => {
        const key = `${r.x},${r.z}`,
          job = this.pending.get(key);
        this.pending.delete(key);
        if (r.error) {
          job?.reject(new Error(r.error));
          return;
        }
        if (this.wanted.has(key)) {
          this.chunks.set(key, r.data);
          this.collision.add(key, r.data, r.x, r.z);
        }
        job?.resolve();
      },
    );
    this.worker.on("error", (e) => {
      this.failure = e instanceof Error ? e : new Error(String(e));
      for (const job of this.pending.values()) job.reject(this.failure);
      this.pending.clear();
    });
  }
  update(positions: readonly { x: number; z: number }[]): Promise<void> {
    if (this.failure) return Promise.reject(this.failure);
    this.collision.updateMany(positions);
    const wanted = new Set<string>(),
      waits: Promise<void>[] = [];
    for (const p of positions) {
      const cx = Math.floor(p.x / this.config.chunkSize),
        cz = Math.floor(p.z / this.config.chunkSize);
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx,
            z = cz + dz,
            key = `${x},${z}`;
          wanted.add(key);
          if (this.chunks.has(key)) continue;
          let job = this.pending.get(key);
          if (!job) {
            let resolve!: () => void, reject!: (e: Error) => void;
            const promise = new Promise<void>((a, b) => {
              resolve = a;
              reject = b;
            });
            job = { resolve, reject, promise };
            this.pending.set(key, job);
            this.worker.postMessage({ x, z });
          }
          waits.push(job.promise);
        }
    }
    this.wanted = wanted;
    for (const key of this.chunks.keys())
      if (!wanted.has(key)) {
        this.collision.remove(key);
        this.chunks.delete(key);
      }
    return Promise.all(waits).then(() => {});
  }
  async dispose(): Promise<void> {
    await this.worker.terminate();
    for (const key of this.chunks.keys()) this.collision.remove(key);
    this.chunks.clear();
  }
}
