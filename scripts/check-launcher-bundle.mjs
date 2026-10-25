import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { gzipSync } from "node:zlib";

const manifest = JSON.parse(
  await readFile(
    new URL("../dist/.vite/manifest.json", import.meta.url),
    "utf8",
  ),
);
const visited = new Set();
const files = new Set();
function visit(key) {
  if (visited.has(key)) return;
  visited.add(key);
  const chunk = manifest[key];
  if (!chunk) throw new Error(`Missing build chunk: ${key}`);
  files.add(chunk.file);
  for (const css of chunk.css ?? []) files.add(css);
  for (const dependency of chunk.imports ?? []) visit(dependency);
}
visit("index.html");
let bytes = 0,
  gzip = 0;
for (const file of files) {
  if (
    /^(three|physics|SingleplayerRuntime|MultiplayerGame|MultiplayerSession|GameBootstrap|GatheringHUD|ModCatalog)-/.test(
      basename(file),
    )
  )
    throw new Error(
      `Gameplay leaked into initial launcher dependencies: ${file}`,
    );
  const data = await readFile(new URL(`../dist/${file}`, import.meta.url));
  bytes += data.length;
  gzip += gzipSync(data).length;
}
const entry = manifest["index.html"];
if (!entry.dynamicImports?.includes("src/app/SingleplayerRuntime.ts"))
  throw new Error("Singleplayer must remain a dynamic entry");
if (
  !entry.dynamicImports?.includes(
    "src/ui/react/features/multiplayer/MultiplayerConnect.tsx",
  )
)
  throw new Error("Multiplayer configuration must remain a dynamic entry");
console.log(
  JSON.stringify(
    {
      initialAssets: [...files],
      bytes,
      gzipBytes: gzip,
      excludes: ["Three.js", "Rapier", "world runtime", "world styles"],
    },
    null,
    2,
  ),
);
