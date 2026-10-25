import { updateLoading } from "../loading/LoadingOverlay";
import "../../../../network/multiplayer.css";
import { useRef, useState } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { flushSync } from "react-dom";
import {
  DEFAULT_GUEST_PROFILE,
  guestProfiles,
  saveGuestProfile,
  selectedGuestProfile,
  selectGuestProfile,
} from "../../../../network/GuestProfiles";
import type { MultiplayerGame } from "../../../../network/MultiplayerGame";
import type { MultiplayerSession } from "../../../../network/MultiplayerSession";

function initialProfile() {
  try {
    const profiles = guestProfiles(),
      selected = selectedGuestProfile();
    return { profiles, selected, error: "" };
  } catch {
    return {
      profiles: [{ id: DEFAULT_GUEST_PROFILE, name: "Explorer" }],
      selected: DEFAULT_GUEST_PROFILE,
      error:
        "Browser storage is unavailable. Allow local storage to keep your character.",
    };
  }
}
export function MultiplayerConnect({
  connected,
  back,
  prepare,
}: {
  connected: () => void;
  back?: () => void;
  prepare?: () => Promise<void>;
}) {
  const [initial] = useState(initialProfile);
  const [profiles, setProfiles] = useState(initial.profiles),
    [profile, setProfile] = useState(initial.selected);
  const [name, setName] = useState(
    initial.profiles.find((p) => p.id === initial.selected)?.name ?? "Explorer",
  );
  const [endpoint, setEndpoint] = useState(
    import.meta.env.VITE_GAME_SERVER_URL ||
      (location.hostname === "game.maciejostrowski.dev"
        ? "https://api.game.maciejostrowski.dev"
        : "http://localhost:2567"),
  );
  const [status, setStatus] = useState(initial.error),
    [busy, setBusy] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const connecting = useRef(false);
  const local = new URL(location.href);
  local.searchParams.delete("multiplayer");
  const disabled = busy || !!initial.error;
  async function connect(): Promise<void> {
    if (disabled || connecting.current) return;
    connecting.current = true;
    setBusy(true);
    setStatus("Connecting to world…");
    let session: MultiplayerSession | undefined,
      game: MultiplayerGame | undefined;
    try {
      selectGuestProfile(profile);
      saveGuestProfile({ id: profile, name });
      await prepare?.();
      const { MultiplayerSession } =
        await import("../../../../network/MultiplayerSession");
      session = new MultiplayerSession(endpoint.trim(), profile);
      await session.connect(name.trim());
      document.body.classList.add("multiplayer-menu");
      updateLoading({
        visible: true,
        title: "Joining your shared world",
        detail: "Preparing the renderer and restoring server state.",
        retry: "",
        recoverable: false,
      });
      const { MultiplayerGame } =
        await import("../../../../network/MultiplayerGame");
      game = new MultiplayerGame(session);
      await game.start();
      connected();
    } catch (error) {
      game?.dispose();
      await session?.disconnect();
      document.body.classList.remove("multiplayer-menu", "multiplayer-game");
      updateLoading({ visible: false });
      setStatus(
        String(error).includes("Player already connected")
          ? "This character is already connected in another tab. Choose New profile to join as a different player, or close the other session and retry. After a lost connection, reconnection is reserved for up to 20 seconds. Changing Display name does not change the character."
          : String(error),
      );
      setBusy(false);
      connecting.current = false;
    }
  }
  return (
    <form
      className="multiplayer-connect"
      onSubmit={(event) => {
        event.preventDefault();
        void connect();
      }}
    >
      <p className="eyebrow">TERRA / SHARED WORLDS</p>
      <h1>Multiplayer</h1>
      <h2>Join Server</h2>
      <label>
        Server URL
        <input
          name="endpoint"
          type="url"
          required
          maxLength={256}
          value={endpoint}
          disabled={disabled}
          onChange={(event) => setEndpoint(event.target.value)}
        />
      </label>
      <label>
        Character profile
        <span className="multiplayer-profiles">
          <select
            name="profile"
            aria-describedby="profile-help"
            value={profile}
            disabled={disabled}
            onChange={(event) => {
              try {
                selectGuestProfile(event.target.value);
                setProfile(event.target.value);
                setName(
                  profiles.find((p) => p.id === event.target.value)?.name ??
                    "Explorer",
                );
                setStatus("");
              } catch (error) {
                setStatus(String(error));
              }
            }}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.id === DEFAULT_GUEST_PROFILE ? " (original character)" : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="multiplayer-new-profile"
            disabled={disabled}
            onClick={() => {
              try {
                const existing = guestProfiles();
                let label = `Explorer ${existing.length + 1}`;
                while (existing.some((p) => p.name === label)) label += "+";
                const next = { id: crypto.randomUUID(), name: label };
                saveGuestProfile(next);
                selectGuestProfile(next.id);
                setProfiles(guestProfiles());
                setProfile(next.id);
                setName(next.name);
                setStatus(
                  "New character selected. Set a display name and connect.",
                );
                nameInput.current?.focus();
                nameInput.current?.select();
              } catch (error) {
                setStatus(String(error));
              }
            }}
          >
            New profile
          </button>
        </span>
      </label>
      <p id="profile-help" className="multiplayer-help">
        Each profile has its own server character and inventory. To play in two
        tabs, choose a different profile in each tab.
      </p>
      <label>
        Display name
        <input
          name="name"
          ref={nameInput}
          required
          maxLength={24}
          value={name}
          disabled={disabled}
          aria-describedby="name-help"
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <p id="name-help" className="multiplayer-help">
        Changing the name keeps the same character. Your single-player worlds
        stay separate.
      </p>
      <button type="submit" disabled={disabled}>
        Connect
      </button>
      {back ? (
        <button type="button" disabled={busy} onClick={back}>
          Back
        </button>
      ) : (
        <a className="multiplayer-local" href={local.href}>
          Single Player
        </a>
      )}
      <p role="status" aria-live="polite">
        {status}
      </p>
    </form>
  );
}
export function installReactSessionSwitcher(): void {
  const host = document.createElement("span");
  host.style.display = "contents";
  document.querySelector(".top-actions")?.prepend(host);
  const root = createRoot(host, "MultiplayerConnect");
  const url = new URL(location.href);
  url.searchParams.delete("multiplayer");
  url.searchParams.delete("mode");
  url.searchParams.delete("seed");
  flushSync(() =>
    root.render(
      <a className="multiplayer-switch" href={url.href}>
        Main menu
      </a>,
    ),
  );
  window.addEventListener("pagehide", () => root.unmount(), { once: true });
}
export function mountMultiplayerConnect(): void {
  document.body.classList.add("multiplayer-menu");
  updateLoading({ visible: false });
  const host = document.createElement("div");
  host.style.display = "contents";
  document.body.append(host);
  const root = createRoot(host, "MultiplayerConnect");
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    root.unmount();
    host.remove();
  };
  flushSync(() => root.render(<MultiplayerConnect connected={dispose} />));
  window.addEventListener("pagehide", dispose, { once: true });
}
