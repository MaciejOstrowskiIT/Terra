import "../style.css";
import "../styles/90-workspaces.css";
import "../styles/95-mobile.css";
import "../styles/96-building-workspace.css";
import "../styles/97-tablet-input.css";
import "../ui/react/styles/tailwind.css";
import { mountAppShell } from "../ui/react/shell/AppShell";
import { initializeMods } from "../mods/ModBootstrap";

let mounted = false;
let mods: Promise<void> | undefined;

/** Shared presentation/content initialization, deliberately imported only after Play/Connect. */
export async function prepareGameShell(): Promise<void> {
  if (!mounted) {
    mountAppShell();
    mounted = true;
  }
  const host = document.getElementById("app-shell");
  if (host) host.inert = !!document.getElementById("game-launcher");
  try {
    await (mods ??= initializeMods());
  } catch (error) {
    mods = undefined;
    throw error;
  }
}
