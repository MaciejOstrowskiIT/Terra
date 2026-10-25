import { generationMetadata } from "./GenerationMetadata";
import type { ChunkData, ChunkRequest } from "./types";

// Bump whenever generation code changes without a new world-generator version.
export const TERRAIN_CACHE_REVISION = 4;
export function generatedChunkKey(
  job: ChunkRequest,
  layer: "chunk" | "horizon" = "chunk",
): string {
  return JSON.stringify([
    TERRAIN_CACHE_REVISION,
    layer,
    job.config.seed,
    generationMetadata(job.config, job.config.generatorVersion ?? 1),
    job.detailLevel ?? "near",
    job.segments ?? job.config.resolution,
    job.x,
    job.z,
  ]);
}
interface Entry {
  key: string;
  bytes: number;
  created: number;
  data: ChunkData;
}
function valid(data: ChunkData): boolean {
  return (
    data?.positions instanceof Float32Array &&
    data.normals instanceof Float32Array &&
    data.colors instanceof Float32Array &&
    data.indices instanceof Uint32Array &&
    data.positions.length > 0 &&
    data.positions.length % 3 === 0 &&
    data.normals.length === data.positions.length &&
    data.colors.length === data.positions.length &&
    data.indices.length % 3 === 0 &&
    Array.isArray(data.details)
  );
}
function bytes(data: ChunkData): number {
  let total =
    data.positions.byteLength +
    data.normals.byteLength +
    data.colors.byteLength +
    data.indices.byteLength +
    data.details.length * 128;
  for (const a of [
    data.waterPositions,
    data.waterAttributes,
    data.biomeColors,
    data.grassCoverage,
  ])
    total += a?.byteLength ?? 0;
  if (data.forest)
    for (const a of [
      data.forest.matrices,
      data.forest.colors,
      data.forest.anchors,
      data.forest.parameters,
    ])
      total += a.byteLength;
  for (const s of data.riverSprings ?? [])
    for (const a of [
      s.rocks.positions,
      s.rocks.normals,
      s.rocks.colors,
      s.rocks.indices,
      s.flowPositions,
      s.flowAttributes,
    ])
      total += a.byteLength;
  return total;
}
/** Disposable generation data, separate from saves. Failures always fall back to generation. */
export class GeneratedChunkCache {
  private opening?: Promise<IDBDatabase | null>;
  private pendingWrites = 0;
  private disabled = false;
  constructor(
    private name = "terra-generated-terrain-v1",
    private maxBytes = 64 * 1024 * 1024,
    private maxEntries = 192,
  ) {}
  private open(): Promise<IDBDatabase | null> {
    if (this.disabled || typeof indexedDB === "undefined")
      return Promise.resolve(null);
    return (this.opening ??= new Promise((resolve) => {
      let settled = false;
      const finish = (db: IDBDatabase | null) => {
        if (settled) {
          db?.close();
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(db);
      };
      const timer = setTimeout(() => {
        this.disabled = true;
        finish(null);
      }, 250);
      try {
        const request = indexedDB.open(this.name, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          db.createObjectStore("chunks", { keyPath: "key" }).createIndex(
            "created",
            "created",
          );
          db.createObjectStore("meta");
        };
        request.onsuccess = () => {
          request.result.onversionchange = () => {
            request.result.close();
            this.disabled = true;
          };
          finish(request.result);
        };
        request.onerror = request.onblocked = () => {
          this.disabled = true;
          finish(null);
        };
      } catch {
        this.disabled = true;
        finish(null);
      }
    }));
  }
  async read(key: string): Promise<ChunkData | null> {
    const db = await this.open();
    if (!db) return null;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (data: ChunkData | null) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(data);
        }
      };
      const timer = setTimeout(() => finish(null), 150);
      try {
        const tx = db.transaction("chunks", "readonly"),
          request = tx.objectStore("chunks").get(key);
        request.onsuccess = () =>
          finish(
            request.result && valid(request.result.data)
              ? request.result.data
              : null,
          );
        request.onerror = tx.onabort = () => finish(null);
      } catch {
        finish(null);
      }
    });
  }

  write(key: string, data: ChunkData): Promise<void> {
    if (
      this.disabled ||
      typeof indexedDB === "undefined" ||
      this.pendingWrites >= 2
    )
      return Promise.resolve();
    const size = bytes(data);
    if (size > this.maxBytes || !valid(data)) return Promise.resolve();
    // Clone before returning: the worker transfers/detaches its original buffers immediately.
    const copy = structuredClone(data);
    this.pendingWrites++;
    return this.persist({
      key,
      bytes: size,
      created: Date.now(),
      data: copy,
    }).finally(() => {
      this.pendingWrites--;
    });
  }
  private async persist(entry: Entry): Promise<void> {
    const db = await this.open();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(["chunks", "meta"], "readwrite"),
          store = tx.objectStore("chunks"),
          meta = tx.objectStore("meta");
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => {
          this.disabled = true;
          resolve();
        };
        const old = store.get(entry.key);
        old.onsuccess = () => {
          const usage = meta.get("usage");
          usage.onsuccess = () => {
            const total = usage.result ?? { bytes: 0, count: 0 };
            total.bytes += entry.bytes - (old.result?.bytes ?? 0);
            total.count += old.result ? 0 : 1;
            store.put(entry);
            if (
              total.bytes <= this.maxBytes &&
              total.count <= this.maxEntries
            ) {
              meta.put(total, "usage");
              return;
            }
            const cursor = store.index("created").openCursor();
            cursor.onsuccess = () => {
              const c = cursor.result;
              if (
                !c ||
                (total.bytes <= this.maxBytes && total.count <= this.maxEntries)
              ) {
                meta.put(total, "usage");
                return;
              }
              if (c.primaryKey !== entry.key) {
                total.bytes -= c.value.bytes;
                total.count--;
                c.delete();
              }
              c.continue();
            };
          };
        };
      } catch {
        this.disabled = true;
        resolve();
      }
    });
  }
}
