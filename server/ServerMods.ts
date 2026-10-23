import { realpath, readFile, stat } from "node:fs/promises";
import { resolve, relative, isAbsolute } from "node:path";
import { loadModPacks } from "../src/mods/ModLoader";
/** Explicit operator-selected data directory. Reuse manifest validation, namespaces,
 * dependency ordering and fingerprints. Never import executable mod code on the server. */
export async function loadServerMods(directory?: string) {
  if (!directory) return [];
  const root = await realpath(directory);
  return loadModPacks({
    indexUrl: "https://terra.invalid/mods/mods.json",
    fetch: async (input) => {
      const url = new URL(String(input));
      if (
        url.origin !== "https://terra.invalid" ||
        !url.pathname.startsWith("/mods/") ||
        url.search ||
        url.hash
      )
        throw Error("Invalid server mod path");
      const path = await realpath(
        resolve(root, decodeURIComponent(url.pathname.slice(6))),
      );
      const local = relative(root, path);
      if (
        local.startsWith("..") ||
        isAbsolute(local) ||
        !path.endsWith(".json")
      )
        throw Error("Server mods must be JSON inside MODS_DIRECTORY");
      if ((await stat(path)).size > 65536)
        throw Error("Server mod exceeds 64 KiB");
      return new Response(await readFile(path, "utf8"));
    },
  });
}
