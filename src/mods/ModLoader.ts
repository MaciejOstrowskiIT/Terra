import {
  captureCatalog,
  commitCatalog,
  definitionKinds,
  validateCatalog,
  contentId,
} from "./ModCatalog";
import { createModPerformanceAPI } from "../profiling/ModPerformanceAPI";
import { ModHooks, modHooks } from "./ModHooks";
import { checkedJson, modSession } from "./ModSession";
import type {
  DefinitionKind,
  LoadedMod,
  ModAPI,
  ModCatalog,
  ModDefinitions,
  ModIndex,
  ModManifest,
  ModRegistryAPI,
  TerraMod,
} from "./ModTypes";

const modId = /^[a-z][a-z0-9-]{0,63}$/;
const version = /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/;
const plain = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
function fail(message: string): never {
  throw new Error(`[Mods] ${message}`);
}
function validateManifest(raw: unknown): ModManifest {
  checkedJson(raw);
  if (
    !plain(raw) ||
    raw.apiVersion !== 1 ||
    typeof raw.id !== "string" ||
    !modId.test(raw.id) ||
    typeof raw.version !== "string" ||
    !version.test(raw.version) ||
    typeof raw.name !== "string" ||
    !raw.name.length ||
    raw.name.length > 120 ||
    (raw.description !== undefined && typeof raw.description !== "string") ||
    Object.keys(raw).some(
      (k) =>
        ![
          "apiVersion",
          "id",
          "version",
          "name",
          "description",
          "dependencies",
          "content",
        ].includes(k),
    )
  )
    fail(
      "Invalid manifest (expected API 1, an ID, name and exact semantic version).",
    );
  if (
    raw.dependencies !== undefined &&
    (!plain(raw.dependencies) ||
      Object.entries(raw.dependencies).some(
        ([id, v]) =>
          !modId.test(id) || typeof v !== "string" || !version.test(v),
      ))
  )
    fail(`Invalid dependencies in ${raw.id}. Use exact versions.`);
  if (
    raw.content !== undefined &&
    (!plain(raw.content) ||
      Object.keys(raw.content).some(
        (k) => !definitionKinds.includes(k as DefinitionKind),
      ))
  )
    fail(`Unknown content registry in ${raw.id}.`);
  return raw as unknown as ModManifest;
}

export function orderMods(mods: LoadedMod[]): LoadedMod[] {
  const byId = new Map<string, LoadedMod>();
  for (const mod of mods) {
    validateManifest(mod.manifest);
    if (byId.has(mod.manifest.id)) fail(`Duplicate mod ID: ${mod.manifest.id}`);
    byId.set(mod.manifest.id, mod);
  }
  const sorted: LoadedMod[] = [],
    visiting = new Set<string>(),
    done = new Set<string>();
  const visit = (mod: LoadedMod): void => {
    const id = mod.manifest.id;
    if (done.has(id)) return;
    if (visiting.has(id)) fail(`Dependency cycle involving ${id}.`);
    visiting.add(id);
    for (const [dep, required] of Object.entries(
      mod.manifest.dependencies ?? {},
    ).sort(([a], [b]) => a.localeCompare(b))) {
      const dependency = byId.get(dep);
      if (!dependency || dependency.manifest.version !== required)
        fail(
          `${id} needs ${dep}@${required}. Add that exact version to the enabled list.`,
        );
      visit(dependency);
    }
    visiting.delete(id);
    done.add(id);
    sorted.push(mod);
  };
  mods.forEach(visit);
  return sorted;
}

function merge(base: unknown, patch: unknown): unknown {
  if (!plain(patch)) return structuredClone(patch);
  const next: Record<string, unknown> = plain(base)
    ? structuredClone(base)
    : {};
  for (const [key, value] of Object.entries(patch))
    next[key] = plain(value) ? merge(next[key], value) : structuredClone(value);
  return next;
}

export interface PreparedMods {
  catalog: ModCatalog;
  hooks: ModHooks;
  mods: LoadedMod[];
  conflicts: string[];
}
/** Transactions are staged against clones; bad plugins/data never partially edit gameplay. */
export function prepareMods(
  mods: LoadedMod[],
  baseline = captureCatalog(),
): PreparedMods {
  const catalog = structuredClone(baseline),
    hooks = new ModHooks(),
    sorted = orderMods(mods),
    conflicts: string[] = [],
    patched = new Map<string, string>();
  for (const mod of sorted) {
    const owner = mod.manifest.id;
    let open = true;
    const ensureOpen = (): void => {
      if (!open)
        fail(
          `${owner}: registry/hook registration is only available during setup.`,
        );
    };
    const registry = <K extends DefinitionKind>(
      kind: K,
    ): ModRegistryAPI<ModDefinitions[K]> => ({
      get(id) {
        return structuredClone(catalog[kind][id]);
      },
      all() {
        return structuredClone(
          Object.values(catalog[kind]),
        ) as ModDefinitions[K][];
      },
      register(definition) {
        ensureOpen();
        checkedJson(definition);
        if (kind === "animals" || kind === "weather")
          fail(
            `Adding ${kind} is not supported by API 1; patch an existing definition.`,
          );
        if (
          !plain(definition) ||
          typeof definition.id !== "string" ||
          !contentId.test(definition.id) ||
          !definition.id.startsWith(`${owner}:`)
        )
          fail(`${owner}: new ${kind} IDs must use ${owner}:name.`);
        if (Object.hasOwn(catalog[kind], definition.id))
          fail(`Duplicate ${kind} ID: ${definition.id}`);
        if (
          kind === "items" &&
          (definition as ModDefinitions["items"]).placeable &&
          !["station", "vehicle"].includes((definition as ModDefinitions["items"]).placeable?.kind ?? "")
        )
          fail(
            "New building types need a geometry/interaction adapter; API 1 only patches existing placeables.",
          );
        (catalog[kind] as Record<string, unknown>)[definition.id] =
          structuredClone(definition);
      },
      patch(id, patch) {
        ensureOpen();
        checkedJson(patch);
        if (
          !Object.hasOwn(catalog[kind], id) ||
          !plain(patch) ||
          Object.hasOwn(patch, "id")
        )
          fail(
            `${owner}: cannot patch unknown ${kind} ${id} or change its ID.`,
          );
        // Existing placement dispatch is keyed by built-in item IDs.
        if (kind === "items" && Object.hasOwn(patch, "placeable"))
          fail(
            "Placeable bindings are fixed in API 1. Patch names, stack limits or recipes instead.",
          );
        const token = `${kind}:${id}`,
          previous = patched.get(token);
        if (previous && previous !== owner)
          conflicts.push(
            `${owner} patches ${token} after ${previous}; later fields win.`,
          );
        patched.set(token, owner);
        (catalog[kind] as Record<string, unknown>)[id] = merge(
          catalog[kind][id],
          patch,
        );
      },
    });
    const api: ModAPI = {
      skills: registry("skills"),
      perks: registry("perks"),
      progressionModifiers: registry("progressionModifiers"),
      vehicles: registry("vehicles"),
      version: 1,
      id: owner,
      performance: createModPerformanceAPI(owner, ensureOpen),
      fish: registry("fish"),
      rods: registry("rods"),
      baits: registry("baits"),
      rivers: registry("rivers"),
      waterBiomes: registry("waterBiomes"),
      waterMaterials: registry("waterMaterials"),
      buildings: registry("buildings"),
      stations: registry("stations"),
      fuels: registry("fuels"),
      technologies: registry("technologies"),
      upgrades: registry("upgrades"),
      repairs: registry("repairs"),
      items: registry("items"),
      recipes: registry("recipes"),
      weapons: registry("weapons"),
      consumables: registry("consumables"),
      animals: registry("animals"),
      weather: registry("weather"),
      hooks: {
        environment(handler) {
          ensureOpen();
          hooks.on("environment", owner, handler);
        },
        damage(handler) {
          ensureOpen();
          hooks.on("damage", owner, handler);
        },
        worldLoaded(handler) {
          ensureOpen();
          hooks.on("worldLoaded", owner, handler);
        },
      },
      state: {
        get: () => {
          if (open)
            fail(
              "World state is unavailable during setup. Use a worldLoaded hook.",
            );
          return modSession.get(owner);
        },
        set: (value) => {
          if (open)
            fail(
              "World state is unavailable during setup. Use a worldLoaded hook.",
            );
          modSession.set(owner, value);
        },
      },
    };
    try {
      for (const kind of definitionKinds) {
        const change = mod.manifest.content?.[kind] as
          | {
              add?: ModDefinitions[DefinitionKind][];
              patch?: Record<string, never>;
            }
          | undefined;
        if (change === undefined) continue;
        if (
          !plain(change) ||
          Object.keys(change).some((k) => k !== "add" && k !== "patch") ||
          (change.add !== undefined && !Array.isArray(change.add)) ||
          (change.patch !== undefined && !plain(change.patch))
        )
          fail(`${owner}: invalid ${kind} changes.`);
        const port = registry(kind);
        for (const definition of change.add ?? []) port.register(definition);
        for (const [id, patch] of Object.entries(change.patch ?? {}))
          port.patch(id, patch);
      }
      const result = mod.setup?.(api) as unknown;
      if (result !== undefined)
        fail(`${owner}: setup must be synchronous and return nothing.`);
    } catch (error) {
      fail(`${owner}: ${String(error)}`);
    } finally {
      open = false;
    }
  }
  validateCatalog(catalog);
  return { catalog, hooks, mods: sorted, conflicts };
}

export function installMods(prepared: PreparedMods): void {
  validateCatalog(prepared.catalog);
  commitCatalog(prepared.catalog);
  modHooks.replaceWith(prepared.hooks);
  modSession.configure(
    prepared.mods.map((m) => ({
      id: m.manifest.id,
      version: m.manifest.version,
      fingerprint: m.fingerprint,
    })),
  );
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (plain(value))
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
export async function fingerprint(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonical(value));
  if (typeof crypto !== "undefined" && crypto.subtle?.digest) {
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
  }
  let h = 0;
  for (let i = 0; i < bytes.length; i++) h = (Math.imul(31, h) + bytes[i]) | 0;
  return Math.abs(h).toString(16).padStart(16, "0");
}

export interface BundledPlugin {
  load: () => Promise<{ default: TerraMod }>;
  source: () => Promise<string>;
}
export interface LoaderOptions {
  indexUrl: string;
  fetch?: typeof fetch;
  plugins?: Record<string, BundledPlugin>;
}
export async function loadModPacks(
  options: LoaderOptions,
): Promise<LoadedMod[]> {
  const request = options.fetch ?? fetch,
    indexUrl = new URL(options.indexUrl);
  const read = async (url: URL): Promise<unknown> => {
    const response = await request(url.href, { cache: "no-store" });
    if (!response.ok)
      fail(`Could not load ${url.pathname}: HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > 65536) fail(`${url.pathname} exceeds 64 KiB.`);
    try {
      return JSON.parse(text);
    } catch {
      fail(`Invalid JSON in ${url.pathname}.`);
    }
  };
  const index = (await read(indexUrl)) as ModIndex;
  checkedJson(index);
  if (
    !plain(index) ||
    index.version !== 1 ||
    !Array.isArray(index.enabled) ||
    !index.enabled.every((s) => typeof s === "string") ||
    (index.plugins !== undefined &&
      (!Array.isArray(index.plugins) ||
        !index.plugins.every((s) => typeof s === "string"))) ||
    Object.keys(index).some(
      (k) => !["version", "enabled", "plugins"].includes(k),
    )
  )
    fail("Invalid mods.json index.");
  if (index.enabled.length + (index.plugins?.length ?? 0) > 64)
    fail("At most 64 mods can be enabled.");
  const loaded: LoadedMod[] = [];
  for (const path of index.enabled) {
    const url = new URL(path, indexUrl),
      root = new URL("./", indexUrl);
    if (
      url.origin !== root.origin ||
      !url.pathname.startsWith(root.pathname) ||
      url.search ||
      url.hash ||
      /%2f|%5c/i.test(url.pathname)
    )
      fail("Data packs must be local JSON files inside the mods directory.");
    const manifest = validateManifest(await read(url));
    loaded.push({
      manifest,
      fingerprint: await fingerprint(manifest),
      source: url.pathname,
    });
  }
  for (const name of index.plugins ?? []) {
    const plugin = options.plugins?.[name];
    if (!plugin)
      fail(
        `Plugin ${name} is not bundled. Add src/mods/plugins/${name}.ts and rebuild.`,
      );
    const { default: definition } = await plugin.load();
    const { setup, ...raw } = definition,
      manifest = validateManifest(raw);
    if (setup !== undefined && typeof setup !== "function")
      fail(`Invalid setup in ${name}.`);
    const source = await plugin.source();
    loaded.push({
      manifest,
      setup,
      fingerprint: await fingerprint({ manifest, source }),
      source: `bundled:${name}`,
    });
  }
  return orderMods(loaded);
}
