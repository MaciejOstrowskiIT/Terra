import { it, expect } from "vitest";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadServerMods } from "../server/ServerMods";
import { prepareMods } from "../src/mods/ModLoader";
it("loads validated progression JSON on the authoritative server and refuses executable plugins and traversal", async () => {
  const root = await mkdtemp(join(tmpdir(), "terra-stage18-mods-"));
  try {
    await mkdir(join(root, "lore"));
    await writeFile(
      join(root, "mods.json"),
      JSON.stringify({ version: 1, enabled: ["./lore/mod.json"] }),
    );
    await writeFile(
      join(root, "lore/mod.json"),
      JSON.stringify({
        apiVersion: 1,
        id: "lore",
        version: "1.0.0",
        name: "Lore",
        content: {
          progressionModifiers: {
            add: [{ id: "lore:training", xpMultiplier: 1.5, bonuses: {} }],
          },
        },
      }),
    );
    const packs = await loadServerMods(root);
    expect(packs).toHaveLength(1);
    expect(
      prepareMods(packs).catalog.progressionModifiers["lore:training"]
        .xpMultiplier,
    ).toBe(1.5);
    await writeFile(
      join(root, "mods.json"),
      JSON.stringify({ version: 1, enabled: [], plugins: ["untrusted"] }),
    );
    await expect(loadServerMods(root)).rejects.toThrow();
    await writeFile(
      join(root, "mods.json"),
      JSON.stringify({ version: 1, enabled: ["../outside.json"] }),
    );
    await expect(loadServerMods(root)).rejects.toThrow();
  } finally {
    if (
      !resolve(root).startsWith(resolve(tmpdir()) + "\\") &&
      !resolve(root).startsWith(resolve(tmpdir()) + "/")
    )
      throw Error("Unexpected test directory");
    await rm(root, { recursive: true, force: true });
  }
});
