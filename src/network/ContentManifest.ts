import { captureCatalog } from "../mods/ModCatalog";
import { modSession } from "../mods/ModSession";
import { SIMULATION_REVISION } from "./Protocol";
function canonical(v: unknown): unknown {
  // V8/SpiderMonkey/libm may differ in the last bits of atan2/sqrt used by
  // procedural building sockets. Hash meaningful precision, not platform noise.
  if (typeof v === "number" && Number.isFinite(v))
    return Number(v.toPrecision(12));
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => a.localeCompare(b, "en"))
        .map(([k, value]) => [k, canonical(value)]),
    );
  return v;
}
export async function contentManifest(legacyWorld = false): Promise<string> {
  const definitions = captureCatalog();
  // Additive character progression does not regenerate the existing world. The
  // full handshake hash still verifies all skills/perks on every connection.
  const {
    skills: _s,
    perks: _p,
    progressionModifiers: _m,
    vehicles: _v,
    ...worldDefinitions
  } = definitions;
  // Additive vanilla vehicles must not change the existing PostgreSQL world identity.
  // The full client/server handshake still includes vehicles and every new item/recipe.
  if (legacyWorld)
    for (const id of ["wooden-boat", "bicycle"]) {
      delete worldDefinitions.items[id];
      delete worldDefinitions.recipes[id];
      delete worldDefinitions.buildings[id];
    }
  const bytes = new TextEncoder().encode(
    JSON.stringify(
      canonical({
        revision: SIMULATION_REVISION,
        definitions: legacyWorld ? worldDefinitions : definitions,
        mods: modSession.profile(),
      }),
    ),
  );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
export async function contentParts(): Promise<Record<string, string>> {
  const catalog = captureCatalog();
  return Object.fromEntries(
    await Promise.all(
      Object.entries(catalog).map(async ([key, value]) => {
        const bytes = new TextEncoder().encode(
          JSON.stringify(canonical(value)),
        );
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        return [
          key,
          [...new Uint8Array(digest)]
            .map((b) => b.toString(16).padStart(2, "0"))
            .join(""),
        ];
      }),
    ),
  );
}
