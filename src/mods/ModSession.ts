import {
  MOD_API_VERSION,
  type JsonValue,
  type ModLock,
  type ModSave,
} from "./ModTypes";

export function checkedJson(value: unknown): JsonValue {
  const walk = (v: unknown, depth: number): void => {
    if (depth > 24) throw new Error("Mod data is nested too deeply.");
    if (
      v === null ||
      typeof v === "string" ||
      typeof v === "boolean" ||
      (typeof v === "number" && Number.isFinite(v))
    )
      return;
    if (
      !v ||
      typeof v !== "object" ||
      (Object.getPrototypeOf(v) !== Object.prototype && !Array.isArray(v))
    )
      throw new Error("Mod data must be plain JSON.");
    for (const [key, child] of Object.entries(v)) {
      if (["__proto__", "prototype", "constructor"].includes(key))
        throw new Error(`Forbidden key: ${key}`);
      walk(child, depth + 1);
    }
  };
  walk(value, 0);
  if (JSON.stringify(value).length > 65536)
    throw new Error("Mod state exceeds the 64 KiB JSON limit.");
  return structuredClone(value) as JsonValue;
}

/** Shared profile only. Mutable world state stays on its WorldMutationStore. */
export class ModSession {
  private active: ModLock[] = [];
  private binding?: {
    owner: object;
    state: Record<string, JsonValue>;
    changed: () => void;
  };
  profile(): ModLock[] {
    return structuredClone(this.active);
  }
  configure(profile: ModLock[]): void {
    this.active = structuredClone(profile);
    this.binding = undefined;
  }
  restore(raw: unknown, existingWorld: boolean): ModSave {
    if (raw === undefined) {
      if (existingWorld && this.active.length)
        throw new Error(
          "This world was saved without mods. Restore an empty mod list or choose a new world seed. Its save was left untouched.",
        );
      return { version: MOD_API_VERSION, profile: this.profile(), state: {} };
    }
    checkedJson(raw);
    const data = raw as ModSave;
    if (
      !data ||
      data.version !== 1 ||
      JSON.stringify(data.profile) !== JSON.stringify(this.active)
    )
      throw new Error(
        "This world requires a different mod profile (IDs, versions, content or order). Restore its original mods or choose a new seed. Its save was left untouched.",
      );
    if (
      !data.state ||
      Array.isArray(data.state) ||
      typeof data.state !== "object" ||
      Object.keys(data.state).some(
        (id) => !this.active.some((m) => m.id === id),
      )
    )
      throw new Error("Invalid world mod state. Its save was left untouched.");
    return structuredClone(data);
  }
  bind(
    owner: object,
    state: Record<string, JsonValue>,
    changed: () => void,
  ): void {
    this.binding = { owner, state, changed };
  }
  unbind(owner: object): void {
    if (this.binding?.owner === owner) this.binding = undefined;
  }
  get(id: string): JsonValue {
    if (!this.binding)
      throw new Error("Mod state is available only after a world loads.");
    return structuredClone(this.binding.state[id] ?? null);
  }
  set(id: string, value: JsonValue): void {
    if (!this.binding || !this.active.some((m) => m.id === id))
      throw new Error("No active world state for this mod.");
    const next = checkedJson(value);
    checkedJson({
      version: 1,
      profile: this.profile(),
      state: { ...this.binding.state, [id]: next },
    });
    this.binding.state[id] = next;
    this.binding.changed();
  }
}
export const modSession = new ModSession();
