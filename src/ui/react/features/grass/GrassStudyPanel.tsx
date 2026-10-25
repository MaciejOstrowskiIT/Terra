import { useEffect, useState } from "react";
import { createUIRoot } from "../../bridge/createUIRoot";
import type { GameClientAPI } from "../../../../core/GameClientAPI";
import "./grass-study.css";

interface Measurement {
  mode: string;
  frames: number[];
  draws: number[];
  triangles: number[];
}
const mean = (values: number[]) =>
  values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
export function GrassStudyPanel({
  api,
  ready,
}: {
  api: GameClientAPI;
  ready: () => boolean;
}) {
  const [available, setAvailable] = useState(false),
    [mode, setMode] = useState<"before" | "after">("after");
  const [density, setDensity] = useState(1),
    [distance, setDistance] = useState(55),
    [wind, setWind] = useState(0.6);
  const [status, setStatus] = useState("Waiting for world…"),
    [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Measurement[]>([]);
  const [metrics, setMetrics] = useState({ fps: 0, draws: 0, triangles: 0 });
  const [guard] = useState(() => ({ alive: true }));
  const study = api.world.grassStudy;
  const inspect = () => {
    if (!ready()) return;
    if (!api.flying) api.toggleFly();
    api.input.release();
    api.input.suspended = true;
    api.input.externalOverlay = true;
    api.player.stopMovement();
    api.controls.stop();
    api.camera.position.set(5, api.config.seaLevel + 10.1, 8);
    api.camera.lookAt(8, api.config.seaLevel + 8.3, -12);
    api.look.syncAngles();
  };
  useEffect(() => {
    let started = false;
    const timer = setInterval(() => {
      if (api.config.seed !== "blankgrass") {
        setAvailable(false);
        return;
      }
      if (ready() && !started) {
        started = true;
        inspect();
        setAvailable(true);
        setStatus("40 × 40 m · same camera for both versions");
      }
      setMetrics({
        fps: api.metrics.snapshot().fps,
        draws: api.renderer.info.render.drawCalls,
        triangles: api.renderer.info.render.triangles,
      });
    }, 500);
    document.body.classList.add("grass-study");
    return () => {
      clearInterval(timer);
      guard.alive = false;
      document.body.classList.remove("grass-study");
      api.input.suspended = false;
      api.input.externalOverlay = false;
    };
  }, []);
  const choose = (next: "before" | "after") => {
    study?.setMode(next);
    setMode(next);
  };
  const benchmark = async () => {
    if (!study || busy) return;
    setBusy(true);
    setResults([]);
    inspect();
    const adaptive = api.config.adaptiveQuality;
    api.config.adaptiveQuality = false;
    const entries: Measurement[] = [];
    try {
      setStatus("Warming both variants…");
      study.ground.visible =
        study.grass.visible =
        study.flowers.visible =
        study.before.visible =
          true;
      await api.renderer.compileAsync(api.scene, api.camera);
      for (const variant of ["before", "after", "before", "after"] as const) {
        if (!guard.alive) return;
        choose(variant);
        setStatus(`Measuring ${variant} · ${entries.length + 1}/4`);
        const entry: Measurement = {
          mode: variant,
          frames: [],
          draws: [],
          triangles: [],
        };
        let previous = 0,
          index = 0;
        await new Promise<void>((resolve, reject) => {
          const frame = (now: number) => {
            if (!guard.alive) {
              resolve();
              return;
            }
            if (document.hidden || api.config.seed !== "blankgrass") {
              reject(new Error("Keep the benchmark tab active."));
              return;
            }
            if (index++ > 90 && previous) {
              entry.frames.push(now - previous);
              entry.draws.push(api.renderer.info.render.drawCalls);
              entry.triangles.push(api.renderer.info.render.triangles);
            }
            previous = now;
            if (entry.frames.length >= 180) resolve();
            else requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        });
        entries.push(entry);
      }
      if (guard.alive) {
        setResults(entries);
        setStatus(
          `A/B/A/B complete · ${api.renderer.domElement.width} × ${api.renderer.domElement.height} pixels`,
        );
      }
    } catch (error) {
      if (guard.alive) setStatus(String(error));
    } finally {
      api.config.adaptiveQuality = adaptive;
      if (guard.alive) {
        choose("after");
        setBusy(false);
      }
    }
  };
  return (
    <aside className="grass-study-panel" aria-label="Grass visual study">
      <small>TERRA / MATERIAL STUDY 01</small>
      <h2>A living meadow</h2>
      <p>40 × 40 m · visual prototype · blankgrass</p>
      <div className="grass-study-switch">
        <button
          disabled={!available || busy}
          aria-pressed={mode === "before"}
          onClick={() => choose("before")}
        >
          Before / Przed
        </button>
        <button
          disabled={!available || busy}
          aria-pressed={mode === "after"}
          onClick={() => choose("after")}
        >
          After / Po
        </button>
      </div>
      <fieldset disabled={!available || busy}>
        <label>
          Density · {density.toFixed(1)}×
          <input
            aria-label="Grass density"
            type="range"
            min="0"
            max="2"
            step=".1"
            value={density}
            onChange={(e) => {
              const v = Number(e.target.value);
              setDensity(v);
              setResults([]);
              if (study) {
                study.density = v;
                study.update();
              }
            }}
          />
        </label>
        <label>
          Distance · {distance} m
          <input
            aria-label="Grass distance"
            type="range"
            min="8"
            max="100"
            step="1"
            value={distance}
            onChange={(e) => {
              const v = Number(e.target.value);
              setDistance(v);
              setResults([]);
              if (study) study.distance.value = v;
            }}
          />
        </label>
        <label>
          Wind · {wind.toFixed(1)}
          <input
            aria-label="Grass wind"
            type="range"
            min="0"
            max="1"
            step=".1"
            value={wind}
            onChange={(e) => {
              const v = Number(e.target.value);
              setWind(v);
              setResults([]);
              if (study) study.wind.value = v;
            }}
          />
        </label>
      </fieldset>
      <div className="grass-study-buttons">
        <button disabled={!available || busy} onClick={() => void benchmark()}>
          Compare performance A/B
        </button>
        <button disabled={!available || busy} onClick={inspect}>
          Reset camera
        </button>
        <button
          disabled={busy}
          onClick={() => {
            api.input.externalOverlay = false;
            api.input.suspended = false;
            api.input.resumeAfterOverlay();
          }}
        >
          Explore
        </button>
      </div>
      <p role="status">{status}</p>
      <dl>
        <dt>Live FPS</dt>
        <dd>{metrics.fps.toFixed(0)}</dd>
        <dt>Draw calls / triangles</dt>
        <dd>
          {metrics.draws} / {metrics.triangles.toLocaleString()}
        </dd>
        <dt>Grass / generation</dt>
        <dd>
          {study?.grass.count.toLocaleString()} clumps ·{" "}
          {study?.generatedMs.toFixed(1)} ms
        </dd>
      </dl>
      {results.length > 0 && (
        <table>
          <caption>Frame interval (not isolated GPU time)</caption>
          <thead>
            <tr>
              <th>Variant</th>
              <th>FPS</th>
              <th>Mean ms</th>
              <th>P95 ms</th>
              <th>Calls</th>
              <th>Triangles</th>
            </tr>
          </thead>
          <tbody>
            {["before", "after"].map((variant) => {
              const selected = results.filter((r) => r.mode === variant),
                frames = selected
                  .flatMap((r) => r.frames)
                  .sort((a, b) => a - b);
              return (
                <tr key={variant}>
                  <th>{variant}</th>
                  <td>{(1000 / mean(frames)).toFixed(0)}</td>
                  <td>{mean(frames).toFixed(2)}</td>
                  <td>{frames[Math.floor(frames.length * 0.95)].toFixed(2)}</td>
                  <td>{mean(selected.flatMap((r) => r.draws)).toFixed(0)}</td>
                  <td>
                    {Math.round(
                      mean(selected.flatMap((r) => r.triangles)),
                    ).toLocaleString()}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </aside>
  );
}
export function mountGrassStudyPanel(api: GameClientAPI, ready: () => boolean) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createUIRoot(host, "GrassStudyPanel");
  root.render(<GrassStudyPanel api={api} ready={ready} />);
  return () => {
    root.unmount();
    host.remove();
  };
}
