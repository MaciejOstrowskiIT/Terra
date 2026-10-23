import { type Client } from "@colyseus/core";
import { RingBuffer, distribution } from "../src/profiling/RingBuffer";

export class ServerProfiler {
  bytesOut = 0;
  messagesOut = 0;
  readonly samples = new Map<string, RingBuffer<number>>();
  readonly traffic = new Map<
    string,
    {
      bytes: number;
      messages: number;
      patchBytes: number;
      patches: number;
      lastPatch: number;
      maxPatch: number;
      queued: number;
      categories: Record<string, number>;
    }
  >();
  record(name: string, value: number): void {
    let ring = this.samples.get(name);
    if (!ring) {
      ring = new RingBuffer(2048);
      this.samples.set(name, ring);
    }
    ring.push(value);
  }
  summary(name: string) {
    const ring = this.samples.get(name);
    if (!ring?.size) return null;
    const values = ring.all(),
      stats = distribution(values),
      sorted = [...values].sort((a, b) => a - b);
    return {
      count: stats.count,
      p50: sorted[Math.floor((sorted.length - 1) * 0.5)],
      p95: stats.p95,
      p99: stats.p99,
      max: stats.max,
      average: stats.average,
    };
  }
  attach(client: Client): void {
    const t = {
      bytes: 0,
      messages: 0,
      patchBytes: 0,
      patches: 0,
      lastPatch: 0,
      maxPatch: 0,
      queued: 0,
      categories: {} as Record<string, number>,
    };
    this.traffic.set(client.sessionId, t);
    let category = "other";
    const send = client.send.bind(client),
      raw = client.raw.bind(client);
    client.send = (type: never, ...args: unknown[]) => {
      const previous = category;
      category = String(type);
      try {
        return (send as (...v: unknown[]) => void)(type, ...args);
      } finally {
        category = previous;
      }
    };
    client.raw = (data, options, cb) => {
      const ref = client.ref as unknown as { bufferedAmount?: number };
      t.queued = ref.bufferedAmount ?? 0;
      if (t.queued > 524288) {
        client.leave(4009, "Connection too slow; reconnect to resynchronize");
        return;
      }
      t.bytes += data.byteLength;
      t.messages++;
      this.bytesOut += data.byteLength;
      this.messagesOut++;
      const kind =
        data[0] === 15
          ? "schemaPatch"
          : data[0] === 14
            ? "schemaFull"
            : category;
      t.categories[kind] = (t.categories[kind] ?? 0) + data.byteLength;
      if (kind === "schemaPatch") {
        t.patchBytes += data.byteLength;
        t.patches++;
        t.lastPatch = data.byteLength;
        t.maxPatch = Math.max(t.maxPatch, data.byteLength);
        this.record("patchBytes", data.byteLength);
      }
      raw(data, options, cb);
    };
  }
  detach(client: Client): void {
    this.traffic.delete(client.sessionId);
  }
}
