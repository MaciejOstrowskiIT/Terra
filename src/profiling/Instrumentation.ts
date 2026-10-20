import { PerformanceProfiler } from "./PerformanceProfiler";

type Method = (...args: unknown[]) => unknown;
/** Wrappers exist only while profiling is enabled, and restore exact method ownership. */
export class Instrumentation {
  private undo: (() => void)[] = [];
  constructor(private profiler: PerformanceProfiler) {}
  wrap(
    target: object,
    key: string,
    zone: string | ((receiver: unknown, args: unknown[]) => string),
    counter?: string,
    skip?: () => boolean,
  ): void {
    const object = target as Record<string, unknown>,
      original = object[key];
    if (typeof original !== "function") return;
    const owned = Object.hasOwn(object, key),
      p = this.profiler;
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      if (skip?.()) return undefined;
      if (counter) p.count(counter);
      const token = p.begin(typeof zone === "string" ? zone : zone(this, args));
      try {
        return (original as Method).apply(this, args);
      } finally {
        p.end(token);
      }
    };
    object[key] = wrapped;
    this.undo.push(() => {
      if (object[key] === wrapped) {
        if (owned) object[key] = original;
        else delete object[key];
      }
    });
  }
  asyncWall(target: object, key: string, label: string): void {
    const object = target as Record<string, unknown>,
      original = object[key];
    if (typeof original !== "function") return;
    const owned = Object.hasOwn(object, key),
      p = this.profiler;
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      const start = p.now(),
        token = p.begin(`${label}.sync-init`);
      let result: unknown;
      try {
        result = (original as Method).apply(this, args);
      } finally {
        p.end(token);
      }
      if (result instanceof Promise)
        return result.finally(() => p.asyncLatency(label, start));
      return result;
    };
    object[key] = wrapped;
    this.undo.push(() => {
      if (object[key] === wrapped) {
        if (owned) object[key] = original;
        else delete object[key];
      }
    });
  }
  restore(): void {
    for (const fn of this.undo.reverse()) fn();
    this.undo = [];
  }
}
