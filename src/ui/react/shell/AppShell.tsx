import { LoadingOverlay } from "../features/loading/LoadingOverlay";
import { WorldIndicators } from "../features/hud/WorldIndicators";
import { BoundElement } from "../bridge/UIBindings";
import { createUIRoot as createRoot } from "../bridge/createUIRoot";
import { flushSync } from "react-dom";

/** Static React host. Dynamic views subscribe independently, never the game loop. */
export function AppShell() {
  return (
    <>
      <canvas
        id="world"
        aria-label="Procedural 3D landscape. Click to enter first-person exploration."
      ></canvas>
      <header className="topbar">
        <a className="brand" href="./" aria-label="Terra home">
          <svg viewBox="0 0 36 32" fill="none">
            <path
              d="m2 27 13-23 9 15 5-9 11 17H2Z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path d="m10 14 5 3 4-3" stroke="currentColor" strokeWidth="2" />
          </svg>
          <span>
            terra<span className="brand-period">.</span>
          </span>
          <span className="brand-divider"></span>
          <span className="brand-caption">WORLD EXPLORER</span>
        </a>
        <div className="top-actions">
          <a className="icon-button" href={import.meta.env.BASE_URL}>
            Main menu
          </a>
          <span className="version">EXPERIMENT 011</span>
          <button
            id="settings"
            className="icon-button"
            aria-label="Open world settings"
            aria-controls="developer-panel"
            aria-expanded="false"
          >
            <svg viewBox="0 0 24 24">
              <path d="M4 7h16M4 17h16M9 4v6m6 4v6" />
            </svg>
            <span>Settings</span>
          </button>
        </div>
      </header>

      <aside className="world-card" aria-label="World overview">
        <div className="eyebrow">
          <span className="tiny-cross">✳</span> PROCEDURAL LANDSCAPES
        </div>
        <h1>
          A world.
          <br />
          Without an end.
        </h1>
        <p className="intro">
          Beyond the horizon, there’s always
          <br />
          somewhere you haven’t been.
        </p>
        <div className="card-rule"></div>
        <div className="field-heading">
          <label htmlFor="seed-input">WORLD SEED</label>
          <span>01 / GENERATION</span>
        </div>
        <div className="seed-field">
          <svg viewBox="0 0 20 20">
            <path d="M7 3 5 17M14 3l-2 14M3 7h14M2 13h14" />
          </svg>
          <input
            id="seed-input"
            type="text"
            defaultValue="alpine-2408"
            maxLength={120}
            spellCheck="false"
            aria-label="World seed"
          />
          <button
            id="regenerate"
            aria-label="Regenerate world with this seed"
            title="Regenerate world"
          >
            <svg viewBox="0 0 20 20">
              <path d="M16 8a6 6 0 1 0 0 5M16 3v5h-5" />
            </svg>
          </button>
        </div>
        <div className="seed-note">One seed. An entirely unique world.</div>
        <button id="explore" className="explore-button">
          <BoundElement as="span" id="explore-label">
            Enter world
          </BoundElement>
          <svg viewBox="0 0 24 24">
            <path d="M4 12h15m-6-6 6 6-6 6" />
          </svg>
        </button>
        <div className="flight-note">
          <span className="keycap">↵</span> Click to explore · Esc to release
        </div>
        <div className="card-rule second-rule"></div>
        <div className="biome-heading">
          <span className="biome-icon">◈</span>
          <div>
            <span className="small-label">BENEATH YOUR FEET</span>
            <BoundElement as="strong" id="biome">
              Discovering…
            </BoundElement>
          </div>
          <span className="live-dot"></span>
        </div>
      </aside>

      <div className="scene-label">
        <span className="scene-line"></span>
        <span>GENERATED, NEVER REPEATED.</span>
      </div>
      <div className="world-location">
        <span className="small-label">CURRENT WORLD</span>
        <BoundElement as="span" id="world-seed">
          alpine-2408
        </BoundElement>
        <BoundElement as="button" id="copy-seed">
          Copy world link ↗
        </BoundElement>
      </div>
      <div className="compass" aria-label="View direction">
        <span className="north">N</span>
        <span className="west">W</span>
        <span className="east">E</span>
        <span className="south">S</span>
        <BoundElement as="svg" id="compass-marker" viewBox="0 0 60 60">
          <path d="m30 9 7 23-7-4-7 4Z" fill="currentColor" />
          <path d="m30 49 7-17-7 4-7-4Z" fill="currentColor" opacity=".25" />
        </BoundElement>
      </div>
      <button
        id="home"
        title="Respawn safely without regenerating the world"
        aria-label="Respawn safely"
      >
        <svg viewBox="0 0 24 24">
          <path d="m3 11 9-8 9 8M6 9v11h12V9M10 20v-6h4v6" />
        </svg>
      </button>

      <footer className="bottom-bar">
        <div className="streaming">
          <BoundElement as="span" id="stream-dot" className="status-dot" />
          <div>
            <BoundElement as="strong" id="stream-status">
              Generating terrain
            </BoundElement>
            <BoundElement as="span" id="status-detail">
              DETERMINISTIC WORLD STREAMING
            </BoundElement>
          </div>
        </div>
        <div className="fps-counter" aria-label="Frames per second">
          <span className="small-label">FPS</span>
          <BoundElement as="strong" id="fps">
            —
          </BoundElement>
        </div>
        <div className="telemetry">
          <div>
            <span className="small-label">POSITION X / Y / Z</span>
            <BoundElement as="strong" id="coordinates">
              0 / 0 / 0
            </BoundElement>
          </div>
          <div>
            <span className="small-label">CHUNK</span>
            <BoundElement as="strong" id="chunk-coordinates">
              0, 0
            </BoundElement>
          </div>
          <div>
            <span className="small-label">LOADED</span>
            <BoundElement as="strong" id="loaded">
              0 / 0
            </BoundElement>
          </div>
          <BoundElement as="span" id="backend" className="backend-badge">
            GPU
          </BoundElement>
        </div>
      </footer>
      <div className="controls-strip">
        <kbd>WASD</kbd>
        <span className="control-text">Move</span>
        <kbd>SPACE</kbd>
        <span className="control-text">Jump</span>
        <kbd>C</kbd>
        <span className="control-text">Crouch</span>
        <kbd>SHIFT</kbd>
        <span className="control-text">Sprint</span>
        <kbd>ALT</kbd>
        <span className="control-text">Dodge</span>
        <kbd>RMB</kbd>
        <span className="control-text">Block</span>
        <kbd>E</kbd>
        <span className="control-text">Interact</span>
        <kbd>F3</kbd>
        <span className="control-text">Fly</span>
      </div>
      <div className="flight-hud">
        <BoundElement as="span" id="crosshair" className="crosshair">
          +
        </BoundElement>
        <div>
          <BoundElement as="span" id="mode-label">
            FIRST PERSON
          </BoundElement>
          <BoundElement as="span" id="speed" hidden>
            48 m/s
          </BoundElement>
          <BoundElement as="span" id="look-hint">
            ESC TO RELEASE
          </BoundElement>
        </div>
      </div>
      <section className="survival-hud" aria-label="Player survival status">
        <div className="survival-state">
          <span className="live-dot"></span>
          <BoundElement as="span" id="movement-state">
            STANDING
          </BoundElement>
          <span className="mode-shortcut">F3 · DEBUG FLIGHT</span>
        </div>
        <div className="vital">
          <div className="vital-label">
            <span>HEALTH</span>
            <BoundElement as="strong" id="health-value">
              100 / 100
            </BoundElement>
          </div>
          <BoundElement
            as="div"
            id="health-track"
            className="vital-track"
            role="progressbar"
            aria-label="Health"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={100}
          >
            <BoundElement as="div" id="health-bar"></BoundElement>
          </BoundElement>
        </div>
        <div className="vital">
          <div className="vital-label">
            <span>STAMINA</span>
            <BoundElement as="strong" id="stamina-value">
              100 / 100
            </BoundElement>
          </div>
          <BoundElement
            as="div"
            id="stamina-track"
            className="vital-track"
            role="progressbar"
            aria-label="Stamina"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={100}
          >
            <BoundElement as="div" id="stamina-bar"></BoundElement>
          </BoundElement>
        </div>
        <div className="survival-controls">
          <kbd>SPACE</kbd> Jump <kbd>C</kbd> Crouch <kbd>SHIFT</kbd> Sprint
        </div>
      </section>
      <BoundElement as="div" id="interaction-prompt" hidden>
        <kbd>E</kbd>
        <BoundElement as="span" id="interaction-label"></BoundElement>
      </BoundElement>
      <BoundElement
        as="div"
        id="ladder-status"
        hidden
        role="status"
        aria-live="polite"
      ></BoundElement>
      <BoundElement
        as="div"
        id="survival-message"
        role="status"
        aria-live="polite"
      ></BoundElement>
      <BoundElement
        as="section"
        id="gathering-hud"
        aria-label="Gathering tools and materials"
      >
        <div className="resource-ledger">
          <span className="material-counter">
            <svg viewBox="0 0 24 24">
              <path d="m3 17 12-12 6 5-12 12Z M6 14l6 5m0-12 6 5" />
            </svg>
            Wood{" "}
            <BoundElement as="strong" id="wood-count">
              0
            </BoundElement>
          </span>
          <span className="material-counter">
            <svg viewBox="0 0 24 24">
              <path d="m3 16 4-10 10-2 5 10-6 7-11-1Z M7 6l5 9 10-1m-10 1 4 6" />
            </svg>
            Stone{" "}
            <BoundElement as="strong" id="stone-count">
              0
            </BoundElement>
          </span>
          <span className="material-counter">
            ✳ Fiber{" "}
            <BoundElement as="strong" id="fiber-count">
              0
            </BoundElement>
          </span>
          <BoundElement as="span" id="save-status">
            Progress saved
          </BoundElement>
        </div>
        <div id="hotbar" role="toolbar" aria-label="Hotbar slots 1 to 6"></div>
        <div className="tool-caption">
          <BoundElement as="strong" id="selected-tool">
            Hands
          </BoundElement>
          <BoundElement as="span" id="selected-tool-help">
            LMB · harvest
          </BoundElement>
          <button id="open-inventory" aria-label="Open inventory">
            Pack <kbd>TAB</kbd>
          </button>
        </div>
      </BoundElement>
      <BoundElement as="div" id="harvest-target" hidden>
        <div className="harvest-heading">
          <BoundElement as="strong" id="harvest-name">
            Tree
          </BoundElement>
          <BoundElement as="span" id="harvest-health">
            120 / 120
          </BoundElement>
        </div>
        <div className="resource-durability">
          <BoundElement as="span" id="harvest-bar"></BoundElement>
        </div>
        <BoundElement as="span" id="harvest-action">
          LMB · hold to harvest
        </BoundElement>
      </BoundElement>
      <div id="resource-floats" aria-hidden="true"></div>

      <aside id="developer-panel" aria-hidden="true">
        <div className="developer-heading">
          <span>THE WORLD LAB</span>
          <button id="close-settings" aria-label="Close settings">
            ×
          </button>
        </div>
        <p>A few variables. Infinite possibilities.</p>
        <BoundElement
          as="pre"
          id="player-debug"
          aria-label="Player physics diagnostics"
        ></BoundElement>
        <BoundElement
          as="pre"
          id="gather-debug"
          aria-label="Gathering and persistence diagnostics"
        ></BoundElement>
        <BoundElement
          as="pre"
          id="building-debug"
          aria-label="Building diagnostics"
        />
        <div id="gui-container"></div>
        <div className="render-stats">
          <span>
            DRAW CALLS{" "}
            <BoundElement as="strong" id="draw-calls">
              0
            </BoundElement>
          </span>
          <span>
            TRIANGLES{" "}
            <BoundElement as="strong" id="triangles">
              0
            </BoundElement>
          </span>
        </div>
        <BoundElement
          as="small"
          id="frame-stats"
          aria-label="Frame timing statistics"
        ></BoundElement>
        <small>
          WASD move · Space jump · Shift sprint · C crouch · E interact · F3
          debug flight · B build · V demolition · 1–6 slots · TAB inventory ·
          hold LMB harvest. Local saves are separate for each seed.
        </small>
      </aside>
      <WorldIndicators />
      <LoadingOverlay />
    </>
  );
}

export function mountAppShell(): void {
  const host = document.getElementById("app-shell")!;
  const root = createRoot(host, "AppShell");
  flushSync(() => root.render(<AppShell />));
  if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
}
