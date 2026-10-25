import { updateLoading } from "./ui/react/features/loading/LoadingOverlay";
import { mountAppShell } from "./ui/react/shell/AppShell";
import "./style.css";
import "./styles/90-workspaces.css";
import "./styles/95-mobile.css";
import "./styles/96-building-workspace.css";
import "./styles/97-tablet-input.css";

import "./ui/react/styles/tailwind.css";

if (typeof crypto !== "undefined" && !crypto.randomUUID) {
  try {
    Object.defineProperty(crypto, "randomUUID", {
      value: () =>
        "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          const v = c === "x" ? r : (r & 0x3) | 0x8;
          return v.toString(16);
        }),
      configurable: true,
      writable: true,
    });
  } catch {}
}
import { GameUICoordinator } from "./ui/GameUICoordinator";
import { Engine } from "./core/Engine";
import { initializeMods } from "./mods/ModBootstrap";
import {
  installSessionSwitcher,
  startMultiplayer,
} from "./network/MultiplayerUI";

mountAppShell();

let engine: Engine | undefined;
async function start(): Promise<void> {
  await initializeMods();
  if (new URLSearchParams(location.search).has("multiplayer")) {
    await startMultiplayer();
    return;
  }
  installSessionSwitcher();
  engine = new Engine();
  engine.attachUI(new GameUICoordinator(engine.clientAPI()));
  await engine.start();
}
start().catch((error: unknown) => {
  console.error(error);
  engine?.dispose();
  updateLoading({
    visible: true,
    title: "Unable to initialize Terra",
    detail: String(error),
    retry: `${location.pathname}?seed=${encodeURIComponent(new URLSearchParams(location.search).get("seed") || "alpine-2408")}&renderer=webgl`,
  });
});
