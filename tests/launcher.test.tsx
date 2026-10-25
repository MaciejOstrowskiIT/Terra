import "fake-indexeddb/auto";
import { afterEach, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Launcher } from "../src/ui/react/features/launcher/Launcher";
import {
  launcherScreen,
  singleplayerURL,
  multiplayerURL,
} from "../src/app/LauncherRoute";
import { openWorldDatabase } from "../src/persistence/WorldDatabase";
import { localWorldSeeds } from "../src/persistence/WorldDirectory";

let count = 0;
const databases: string[] = [];
afterEach(async () => {
  for (const name of databases.splice(0))
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
});

it("opens the mode picker by default and preserves seed/server deep links as configuration", () => {
  expect(launcherScreen(new URL("https://terra.test/"))).toBe("home");
  expect(launcherScreen(new URL("https://terra.test/?renderer=webgl"))).toBe(
    "home",
  );
  expect(launcherScreen(new URL("https://terra.test/?seed=blank"))).toBe(
    "singleplayer",
  );
  expect(
    launcherScreen(new URL("https://terra.test/?multiplayer=1&seed=legacy")),
  ).toBe("multiplayer");
});

it("keeps renderer/debug options while separating local seeds from server worlds", () => {
  const original = new URL(
    "https://terra.test/game/?multiplayer=1&renderer=webgl&terrainCache=off",
  );
  const single = singleplayerURL(original, "  old-world / żółw  ");
  expect(single.searchParams.get("seed")).toBe("old-world / żółw");
  expect(single.searchParams.has("multiplayer")).toBe(false);
  expect(single.searchParams.get("renderer")).toBe("webgl");
  expect(single.searchParams.get("terrainCache")).toBe("off");
  expect(original.searchParams.has("multiplayer")).toBe(true);
  const multi = multiplayerURL(single);
  expect(multi.pathname).toBe("/game/");
  expect(multi.searchParams.has("seed")).toBe(false);
  expect(multi.searchParams.has("mode")).toBe(false);
  expect(multi.searchParams.get("renderer")).toBe("webgl");
});

it.each(["", "   ", "x".repeat(121)])(
  "rejects invalid seeds before launching (%s)",
  (seed) => {
    expect(() =>
      singleplayerURL(new URL("https://terra.test/"), seed),
    ).toThrow();
  },
);

it("renders a mode picker without mounting a world canvas", () => {
  const html = renderToStaticMarkup(
    <Launcher initialURL="https://terra.test/" started={() => {}} />,
  );
  expect(html).toContain("Singleplayer");
  expect(html).toContain("Multiplayer");
  expect(html).not.toContain("<canvas");
  expect(html).not.toContain('id="loading"');
});

it("preserves exact legacy saved-world keys rather than normalizing their seed", () => {
  const seed = " old world ";
  expect(
    singleplayerURL(new URL("https://terra.test/"), seed, [
      seed,
    ]).searchParams.get("seed"),
  ).toBe(seed);
});

it("prefills a seed link without automatically entering or overwriting the world", () => {
  const html = renderToStaticMarkup(
    <Launcher
      initialURL="https://terra.test/?seed=old-world"
      started={() => {}}
    />,
  );
  expect(html).toContain('value="old-world"');
  expect(html).toContain("Play world");
  expect(html).not.toContain("<canvas");
});

it("lists save keys from the existing database without reading or changing saved gameplay", async () => {
  const name = `launcher-directory-${++count}`;
  databases.push(name);
  const db = await openWorldDatabase(name);
  const old = {
    seed: "old-v1",
    version: 1,
    inventory: { valuable: 123 },
    generation: { version: 1 },
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("worlds", "readwrite");
    tx.objectStore("worlds").put(old);
    tx.objectStore("worlds").put({ seed: "blank", version: 11 });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  expect(await localWorldSeeds(name)).toEqual(["blank", "old-v1"]);
  const reopened = await openWorldDatabase(name);
  const saved = await new Promise<unknown>((resolve, reject) => {
    const request = reopened
      .transaction("worlds", "readonly")
      .objectStore("worlds")
      .get("old-v1");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  expect(saved).toEqual(old);
  expect(reopened.version).toBe(1);
  reopened.close();
});

it("handles a new installation with an empty save directory", async () => {
  const name = `launcher-directory-${++count}`;
  databases.push(name);
  expect(await localWorldSeeds(name)).toEqual([]);
});
