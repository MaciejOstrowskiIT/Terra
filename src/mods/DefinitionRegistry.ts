/** A stable lookup view keeps old gameplay imports in sync with startup overrides. */
export function freezeDefinition<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezeDefinition(child);
    Object.freeze(value);
  }
  return value;
}

export class DefinitionRegistry<T extends { id: string }> {
  private entries = new Map<string, T>();
  readonly lookup: Readonly<Record<string, T>>;

  constructor(initial: readonly T[] = []) {
    this.lookup = new Proxy(Object.create(null) as Record<string, T>, {
      get: (_, key) =>
        typeof key === "string" ? this.entries.get(key) : undefined,
      has: (_, key) => typeof key === "string" && this.entries.has(key),
      ownKeys: () => [...this.entries.keys()],
      getOwnPropertyDescriptor: (_, key) =>
        typeof key === "string" && this.entries.has(key)
          ? {
              configurable: true,
              enumerable: true,
              value: this.entries.get(key),
              writable: false,
            }
          : undefined,
      set: () => false,
      deleteProperty: () => false,
      defineProperty: () => false,
      preventExtensions: () => false,
    });
    this.replaceAll(initial);
  }

  register(definition: T): void {
    if (this.entries.has(definition.id))
      throw new Error(`Duplicate definition: ${definition.id}`);
    this.entries.set(
      definition.id,
      freezeDefinition(structuredClone(definition)),
    );
  }
  get(id: string): T | undefined {
    return this.entries.get(id);
  }
  all(): T[] {
    return [...this.entries.values()];
  }
  replaceAll(definitions: readonly T[]): void {
    const next = new Map<string, T>();
    for (const definition of definitions) {
      if (next.has(definition.id))
        throw new Error(`Duplicate definition: ${definition.id}`);
      next.set(definition.id, freezeDefinition(structuredClone(definition)));
    }
    this.entries = next;
  }
}
