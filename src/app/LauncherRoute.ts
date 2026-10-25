export type LauncherScreen = "home" | "singleplayer" | "multiplayer";

export function launcherScreen(url: URL): LauncherScreen {
  if (url.searchParams.has("multiplayer")) return "multiplayer";
  if (
    url.searchParams.has("seed") ||
    url.searchParams.get("mode") === "singleplayer"
  )
    return "singleplayer";
  return "home";
}

export function singleplayerURL(
  current: URL,
  seed: string,
  savedSeeds: readonly string[] = [],
): URL {
  const saved = savedSeeds.includes(seed);
  const normalized = saved ? seed : seed.trim();
  if (!normalized || (!saved && normalized.length > 120))
    throw new Error("Enter a seed between 1 and 120 characters.");
  const url = new URL(current);
  url.searchParams.delete("multiplayer");
  url.searchParams.set("mode", "singleplayer");
  url.searchParams.set("seed", normalized);
  return url;
}

export function multiplayerURL(current: URL): URL {
  const url = new URL(current);
  url.searchParams.delete("seed");
  url.searchParams.delete("mode");
  url.searchParams.set("multiplayer", "1");
  return url;
}
