import { mountLauncher } from "./ui/react/features/launcher/Launcher";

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

mountLauncher();
