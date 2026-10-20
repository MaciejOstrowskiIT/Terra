import { profiler } from "./PerformanceProfiler";
export interface ModPerformanceAPI {
  readonly enabled: boolean;
  registerZone(name: string): void;
  measure<T>(name: string, callback: () => T): T;
  registerCounter(name: string): void;
  counter(name: string, value: number): void;
  registerCategory(name: string): void;
  tagObject(
    object: { userData: Record<string, unknown> },
    category: string,
  ): void;
}
export function createModPerformanceAPI(
  owner: string,
  ensureSetup: () => void,
): ModPerformanceAPI {
  const zones = new Set<string>(),
    counters = new Set<string>(),
    categories = new Set<string>();
  const id = (name: string) => `mod:${owner}/${name}`;
  const register = (set: Set<string>, name: string) => {
    ensureSetup();
    if (
      !/^[a-z][a-z0-9_.-]{0,47}$/.test(name) ||
      (set.size >= 16 && !set.has(name))
    )
      throw new Error(
        "Mod diagnostics need a short local name; at most 16 per kind.",
      );
    set.add(name);
  };
  return {
    get enabled() {
      return profiler.enabled;
    },
    registerZone: (name) => register(zones, name),
    measure(name, callback) {
      if (!zones.has(name))
        throw new Error("Register this profiler zone during setup first.");
      return profiler.measure(id(name), callback);
    },
    registerCounter: (name) => register(counters, name),
    counter(name, value) {
      if (!counters.has(name) || !Number.isFinite(value))
        throw new Error("Invalid/unregistered diagnostic counter.");
      profiler.setCounter(id(name), value);
    },
    registerCategory: (name) => register(categories, name),
    tagObject(object, category) {
      if (!categories.has(category))
        throw new Error("Register the object category first.");
      object.userData.profileCategory = id(category);
    },
  };
}
