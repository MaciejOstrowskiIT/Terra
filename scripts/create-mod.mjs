import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const [id, ...flags] = process.argv.slice(2);
if (!id || id === "--help") {
  console.log(
    "Usage: npm run mod:new -- my-mod [--plugin]\nCreates a JSON pack, or a bundled TypeScript plugin. Enable it in public/mods/mods.json.",
  );
  process.exit(id ? 0 : 1);
}
if (!/^[a-z][a-z0-9-]{0,63}$/.test(id) || flags.some((f) => f !== "--plugin"))
  throw new Error(
    "Use a lowercase mod ID (letters, digits, hyphens) and optional --plugin.",
  );
const root = fileURLToPath(new URL("../", import.meta.url)),
  plugin = flags.includes("--plugin");
const relative = plugin
    ? `src/mods/plugins/${id}.ts`
    : `public/mods/${id}/mod.json`,
  target = path.resolve(root, relative);
try {
  await access(plugin ? target : path.dirname(target));
  throw new Error(`Already exists: ${relative}`);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const template = await readFile(
  path.join(
    root,
    plugin
      ? "src/mods/plugins/example-rules.ts"
      : "public/mods/explorers-pack/mod.json",
  ),
  "utf8",
);
const content = template.replaceAll(
  plugin ? "example-rules" : "explorers-pack",
  id,
);
await mkdir(path.dirname(target), { recursive: true });
await writeFile(target, content, { flag: "wx" });
console.log(
  `Created ${relative}\nEnable it in public/mods/mods.json → ${plugin ? 'plugins: ["' + id + '"]' : 'enabled: ["./' + id + '/mod.json"]'}.\nUse a new world seed. ${plugin ? "Rebuild for production." : "JSON packs do not need a new application build when served from the same mods directory."}\nGuide: docs/modding.md`,
);
