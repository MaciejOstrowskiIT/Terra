import "./style.css";
import "./styles/90-workspaces.css";
import "./styles/95-mobile.css";

import "./ui/react/styles/tailwind.css";
import { mountGameUI } from "./ui/react/mountGameUI";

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
import { Engine } from "./core/Engine";
import { initializeMods } from "./mods/ModBootstrap";
import { installSessionSwitcher, startMultiplayer } from "./network/MultiplayerUI";

let engine: Engine | undefined;
async function start(): Promise<void> {
  await initializeMods();
  if (new URLSearchParams(location.search).has("multiplayer")) {
    await startMultiplayer();
    return;
  }
  installSessionSwitcher();
  engine = new Engine();
  await engine.start();
}
start().catch((error: unknown) => {
  console.error(error);
  engine?.dispose();
  const loading = document.getElementById("loading")!;
  loading.classList.remove("hidden");
  loading.removeAttribute("aria-hidden");
  loading.replaceChildren();
  const title = document.createElement("h2");
  title.textContent = "Unable to initialize Terra";
  const message = document.createElement("p");
  message.textContent = String(error);
  const reload = document.createElement("a");
  reload.href = location.href;
  reload.textContent = "Reload Terra →";
  const retry = document.createElement("a");
  retry.href = `${location.pathname}?seed=${encodeURIComponent(new URLSearchParams(location.search).get("seed") || "alpine-2408")}&renderer=webgl`;
  retry.textContent = "Try WebGL 2 fallback →";
  loading.append(title, message, reload, retry);
});

mountGameUI();