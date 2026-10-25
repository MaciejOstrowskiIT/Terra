import "./launcher.css";
import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { createUIRoot } from "../../bridge/createUIRoot";
import { localWorldSeeds } from "../../../../persistence/WorldDirectory";
import {
  launcherScreen,
  multiplayerURL,
  singleplayerURL,
  type LauncherScreen,
} from "../../../../app/LauncherRoute";
import { updateLoading } from "../loading/LoadingOverlay";

const MultiplayerConnect = lazy(() =>
  import("../multiplayer/MultiplayerConnect").then((module) => ({
    default: module.MultiplayerConnect,
  })),
);

class ConnectionPanelBoundary extends Component<
  { children: ReactNode },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <div role="alert">
        <p>
          Unable to load the connection screen. Reload to get the current
          application files.
        </p>
        <button type="button" onClick={() => location.reload()}>
          Reload launcher
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}

function SingleplayerSetup({
  initialSeed,
  back,
  started,
}: {
  initialSeed: string;
  back(): void;
  started(): void;
}) {
  const [seed, setSeed] = useState(initialSeed);
  const [worlds, setWorlds] = useState<string[]>([]);
  const [reading, setReading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    let active = true;
    localWorldSeeds()
      .then((seeds) => {
        if (active) setWorlds(seeds);
      })
      .catch(() => {
        if (active)
          setNotice(
            "Unable to list local saves. You can still enter an existing world's seed; no save has been changed.",
          );
      })
      .finally(() => {
        if (active) setReading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function play(webgl = false) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const url = singleplayerURL(new URL(location.href), seed, worlds);
      if (webgl) url.searchParams.set("renderer", "webgl");
      history.replaceState(null, "", url);
      const { startSingleplayer } =
        await import("../../../../app/SingleplayerRuntime");
      await startSingleplayer();
      started();
    } catch (error) {
      console.error(error);
      setError(String(error));
      setBusy(false);
    } finally {
      pending.current = false;
    }
  }
  return (
    <form
      className="launcher-setup"
      onSubmit={(event) => {
        event.preventDefault();
        void play();
      }}
      aria-busy={busy}
    >
      <p className="launcher-eyebrow">SINGLEPLAYER / LOCAL WORLDS</p>
      <h1>Your next horizon.</h1>
      <p>Continue a world on this device, or explore somewhere new.</p>
      <label>
        Saved worlds
        <select
          aria-label="Saved worlds"
          disabled={busy || reading || !worlds.length}
          value={worlds.includes(seed) ? seed : ""}
          onChange={(event) => setSeed(event.target.value)}
        >
          <option value="" disabled>
            {reading
              ? "Reading local saves…"
              : worlds.length
                ? "Choose a saved world"
                : "No saved worlds on this device"}
          </option>
          {worlds.map((world) => (
            <option key={world} value={world}>
              {world}
            </option>
          ))}
        </select>
      </label>
      <label>
        World seed
        <input
          name="seed"
          value={seed}
          onChange={(event) => setSeed(event.target.value)}
          required
          maxLength={120}
          disabled={busy}
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      <p className="launcher-help">
        The same seed opens the same save. Existing terrain versions and
        progress are preserved.
      </p>
      {notice && (
        <p className="launcher-help" role="status">
          {notice}
        </p>
      )}
      <div className="launcher-actions">
        <button
          className="launcher-primary"
          type="submit"
          disabled={busy || !seed.trim()}
        >
          {busy
            ? "Loading your world…"
            : worlds.includes(seed) || worlds.includes(seed.trim())
              ? "Continue world"
              : "Play world"}
        </button>
        <button type="button" disabled={busy} onClick={back}>
          Back
        </button>
      </div>
      {busy && (
        <p role="status">
          Loading the game runtime, preparing physics and restoring your world.
          The existing world loader checks readiness before play.
        </p>
      )}
      {error && (
        <div className="launcher-error" role="alert">
          <p>{error}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void play(true);
            }}
          >
            Retry with WebGL 2
          </button>
        </div>
      )}
    </form>
  );
}

export function Launcher({
  initialURL,
  started,
}: {
  initialURL: string;
  started(): void;
}) {
  const initial = new URL(initialURL);
  const [screen, setScreen] = useState<LauncherScreen>(() =>
    launcherScreen(initial),
  );
  const home = () => {
    const url = new URL(location.href);
    url.searchParams.delete("multiplayer");
    url.searchParams.delete("mode");
    url.searchParams.delete("seed");
    history.replaceState(null, "", url);
    updateLoading({ visible: false });
    setScreen("home");
  };
  return (
    <main className="terra-launcher" aria-label="Terra launcher">
      <div className="launcher-landscape" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="launcher-layout">
        <header className="launcher-brand">
          <span>terra.</span>
          <small>A WORLD BEYOND THE HORIZON</small>
        </header>
        <section className="launcher-card" key={screen}>
          {screen === "home" && (
            <>
              <p className="launcher-eyebrow">CHOOSE YOUR ADVENTURE</p>
              <h1>
                Somewhere
                <br />
                worth exploring.
              </h1>
              <p>Choose how you want to enter the world.</p>
              <div className="launcher-modes">
                <button type="button" onClick={() => setScreen("singleplayer")}>
                  <span aria-hidden="true">◈</span>
                  <strong>Singleplayer</strong>
                  <small>
                    Your worlds, your pace.
                    <br />
                    Saved on this device.
                  </small>
                  <b aria-hidden="true">→</b>
                </button>
                <button
                  disabled
                  type="button"
                  // onClick={() => {
                  //   history.replaceState(
                  //     null,
                  //     "",
                  //     multiplayerURL(new URL(location.href)),
                  //   );
                  //   setScreen("multiplayer");
                  // }}
                >
                  <span aria-hidden="true">◇</span>
                  <strong>Multiplayer</strong>
                  <small>
                    A shared world.
                    <br />
                    Join a dedicated server.
                  </small>
                  <b aria-hidden="true">→</b>
                </button>
              </div>
              <p className="launcher-help">
                The game loads after you choose a world or connect to a server.
              </p>
            </>
          )}
          {screen === "singleplayer" && (
            <SingleplayerSetup
              initialSeed={initial.searchParams.get("seed") || "alpine-2408"}
              back={home}
              started={started}
            />
          )}
          {screen === "multiplayer" && (
            <ConnectionPanelBoundary>
              <Suspense
                fallback={<p role="status">Opening server connection…</p>}
              >
                <MultiplayerConnect
                  connected={started}
                  back={home}
                  prepare={async () => {
                    const { prepareGameShell } =
                      await import("../../../../app/GameBootstrap");
                    await prepareGameShell();
                  }}
                />
              </Suspense>
            </ConnectionPanelBoundary>
          )}
        </section>
        <footer className="launcher-footer">
          PROCEDURAL WORLDS · BUILD · EXPLORE · SURVIVE
        </footer>
      </div>
    </main>
  );
}

export function mountLauncher(): void {
  const host = document.createElement("div");
  host.id = "game-launcher";
  document.body.append(host);
  const root = createUIRoot(host, "Launcher");
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    root.unmount();
    host.remove();
    const gameHost = document.getElementById("app-shell");
    if (gameHost) gameHost.inert = false;
    window.removeEventListener("pagehide", dispose);
  };
  flushSync(() =>
    root.render(<Launcher initialURL={location.href} started={dispose} />),
  );
  window.addEventListener("pagehide", dispose, { once: true });
  if (import.meta.hot) import.meta.hot.dispose(dispose);
}
