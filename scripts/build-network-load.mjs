import { build } from "esbuild";
await build({
  entryPoints: {
    index: "scripts/network-load-server.ts",
    "terrain-worker": "server/TerrainWorker.ts",
  },
  outdir: ".docker-local/stage21-load-server",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  packages: "external",
  sourcemap: true,
});
