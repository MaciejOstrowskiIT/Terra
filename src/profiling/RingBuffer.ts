export class RingBuffer<T> {
  private values: T[] = [];
  private cursor = 0;
  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1)
      throw new Error("Invalid capacity");
  }
  push(value: T): void {
    if (this.values.length < this.capacity) this.values.push(value);
    else {
      this.values[this.cursor] = value;
      this.cursor = (this.cursor + 1) % this.capacity;
    }
  }
  get size(): number {
    return this.values.length;
  }
  at(index: number): T | undefined {
    return index < 0 || index >= this.size
      ? undefined
      : this.values[(this.cursor + index) % this.size];
  }
  all(): T[] {
    return Array.from({ length: this.size }, (_, i) => this.at(i)!);
  }
  clear(): void {
    this.values = [];
    this.cursor = 0;
  }
}
export interface Distribution {
  count: number;
  average: number;
  max: number;
  p95: number;
  p99: number;
  fps: number;
  low1: number;
}
export function distribution(values: readonly number[]): Distribution {
  if (!values.length)
    return { count: 0, average: 0, max: 0, p95: 0, p99: 0, fps: 0, low1: 0 };
  const sorted = [...values].sort((a, b) => a - b),
    total = sorted.reduce((a, b) => a + b, 0),
    tail = sorted.slice(Math.floor(sorted.length * 0.99));
  const percentile = (p: number) =>
    sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
  return {
    count: sorted.length,
    average: total / sorted.length,
    max: sorted.at(-1)!,
    p95: percentile(0.95),
    p99: percentile(0.99),
    fps: total > 0 ? (1000 * sorted.length) / total : 0,
    low1: 1000 / (tail.reduce((a, b) => a + b, 0) / tail.length || Infinity),
  };
}
