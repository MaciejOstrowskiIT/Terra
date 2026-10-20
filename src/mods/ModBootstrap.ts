import type GUI from "lil-gui";
import {
  loadModPacks,
  prepareMods,
  installMods,
  type BundledPlugin,
} from "./ModLoader";
import { modSession } from "./ModSession";
import type { TerraMod } from "./ModTypes";

const modules = import.meta.glob<{ default: TerraMod }>("./plugins/*.ts");
const sources = import.meta.glob<string>("./plugins/*.ts", {
  query: "?raw",
  import: "default",
});
const plugins: Record<string, BundledPlugin> = {};
for (const [path, load] of Object.entries(modules)) {
  const name = path.slice("./plugins/".length, -3);
  plugins[name] = { load, source: sources[path] };
}
let conflicts: string[] = [];
export async function initializeMods(): Promise<void> {
  const url = new URL(
    `${import.meta.env.BASE_URL}mods/mods.json`,
    location.href,
  );
  const mods = await loadModPacks({ indexUrl: url.href, plugins });
  const prepared = prepareMods(mods);
  installMods(prepared);
  conflicts = prepared.conflicts;
  for (const conflict of conflicts) console.info(`[Mods] ${conflict}`);
}
export function addModControls(gui: GUI): void {
  const folder = gui.addFolder("Mods & API"),
    profile = modSession.profile();
  const view = {
    api: "Terra Mod API 1",
    profile: profile.length ? `${profile.length} enabled` : "Vanilla (no mods)",
    configuration: "public/mods/mods.json",
    conflicts: conflicts.length ? conflicts.join(" | ") : "None",
  };
  folder.add(view, "api").name("API version").disable();
  folder.add(view, "profile").name("Mod profile").disable();
  for (const mod of profile)
    folder
      .add(
        { value: `${mod.version} · ${mod.fingerprint.slice(0, 12)}` },
        "value",
      )
      .name(mod.id)
      .disable();
  folder.add(view, "configuration").name("Enable packs in").disable();
  folder.add(view, "conflicts").name("Patch conflicts").disable();
  folder.close();
}
