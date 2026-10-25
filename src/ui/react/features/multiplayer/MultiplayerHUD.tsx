import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { flushSync } from "react-dom";
import { BoundElement, uiBindings } from "../../bridge/UIBindings";
import { uiPerformance } from "../../../../profiling/UIPerformance";
export function mountMultiplayerHUD(actions: {
  enter(): void;
  disconnect(): void;
  settings(): void;
  drop(): void;
  resync(): void;
  graphics: {
    renderDistance: number;
    detailDistance?: number;
    simulationDistance?: number;
    objectDetail?: number;
    grassDensity?: number;
    grassDistance?: number;
    grassEnabled?: boolean;
    grassWind?: boolean;
  };
  changeGraphics(
    key:
      | "renderDistance"
      | "detailDistance"
      | "simulationDistance"
      | "objectDetail"
      | "grassDensity"
      | "grassDistance",
    value: number,
  ): void;
  changeGrass(key: "grassEnabled" | "grassWind", enabled: boolean): void;
  forest: { enabled: boolean; adaptive: boolean };
  simulation: { latencyMs: number; jitterMs: number; inputLossPercent: number };
}) {
  const host = document.createElement("div"),
    root = createRoot(host, "MultiplayerHUD");
  document.body.append(host);
  let networkOpen = false;
  const toggleNetwork = () => {
    networkOpen = !networkOpen;
    uiBindings.hidden("mp-network", !networkOpen);
  };
  flushSync(() =>
    root.render(
      <section className="multiplayer-hud">
        <details>
          <summary>Graphics / view distance</summary>
          {(
            [
              ["renderDistance", "Landscape distance (chunks)", 2, 64, 1],
              ["detailDistance", "Detailed terrain (chunks)", 2, 6, 1],
              ["simulationDistance", "Local physics distance (m)", 96, 256, 16],
              ["objectDetail", "Object detail reach", 0.5, 1.5, 0.1],
              ["grassDensity", "Grass density", 0, 2, 0.1],
              ["grassDistance", "Grass distance (m)", 16, 96, 8],
            ] as const
          ).map(([key, label, min, max, step]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                min={min}
                max={max}
                step={step}
                defaultValue={
                  actions.graphics[key] ??
                  (key === "grassDensity"
                    ? 1
                    : key === "grassDistance"
                      ? 56
                      : min)
                }
                onChange={(e) => {
                  const n = Number(e.currentTarget.value);
                  if (Number.isFinite(n))
                    actions.changeGraphics(
                      key,
                      Math.max(min, Math.min(max, n)),
                    );
                }}
              />
            </label>
          ))}
          {(
            [
              ["enabled", "Distant forests"],
              ["adaptive", "Adaptive forest quality"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="checkbox"
                defaultChecked={actions.forest[key]}
                onChange={(e) => {
                  actions.forest[key] = e.currentTarget.checked;
                }}
              />
            </label>
          ))}
          {(["grassEnabled", "grassWind"] as const).map((key) => (
            <label key={key}>
              {key === "grassEnabled" ? "Enable grass" : "Grass wind"}
              <input
                type="checkbox"
                defaultChecked={actions.graphics[key] !== false}
                onChange={(e) => actions.changeGrass(key, e.target.checked)}
              />
            </label>
          ))}
          <BoundElement as="p" id="mp-graphics" />
        </details>
        {import.meta.env.DEV && (
          <details>
            <summary>Network simulation (development)</summary>
            {(
              [
                ["latencyMs", "One-way message delay (ms)", 1000],
                ["jitterMs", "Message jitter (ms)", 500],
                ["inputLossPercent", "Input omission (%)", 50],
              ] as const
            ).map(([key, label, max]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  min={0}
                  max={max}
                  defaultValue={actions.simulation[key]}
                  onChange={(e) => {
                    actions.simulation[key] = Math.max(
                      0,
                      Math.min(max, Number(e.currentTarget.value) || 0),
                    );
                  }}
                />
              </label>
            ))}
            <button onClick={actions.drop}>
              Simulate disconnect / reconnect
            </button>
            <button onClick={actions.resync}>Resync nearby world</button>
          </details>
        )}
        <button onClick={actions.settings}>Settings / Test tools</button>
        <details>
          <summary>UI performance</summary>
          <button
            onClick={() => {
              uiPerformance.start();
              uiBindings.text(
                "mp-ui-performance",
                "Recording UI CPU. Stop capture to read results.",
              );
            }}
          >
            Start UI capture
          </button>
          <button
            onClick={() => {
              uiPerformance.stop();
              uiBindings.text(
                "mp-ui-performance",
                JSON.stringify(uiPerformance.snapshot(), null, 2),
              );
            }}
          >
            Stop / show UI results
          </button>
          <button
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob(
                  [
                    JSON.stringify(
                      {
                        format: "terra-ui-performance",
                        version: 1,
                        ui: uiPerformance.snapshot(),
                      },
                      null,
                      2,
                    ),
                  ],
                  { type: "application/json" },
                ),
              );
              const link = document.createElement("a");
              link.href = url;
              link.download = `terra-ui-profile-${Date.now()}.json`;
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            Download UI JSON
          </button>
          <BoundElement as="pre" id="mp-ui-performance" />
        </details>
        <button onClick={actions.enter}>Enter shared world</button>
        <button onClick={toggleNetwork}>Network</button>
        <button onClick={actions.disconnect}>Disconnect</button>
        <BoundElement
          as="button"
          id="mp-recover"
          hidden
          onClick={() => location.reload()}
        >
          Rejoin saved character
        </BoundElement>
        <BoundElement as="p" id="mp-message" />
        <BoundElement as="pre" id="mp-network" hidden />
      </section>,
    ),
  );
  return {
    toggleNetwork,
    get networkOpen() {
      return networkOpen;
    },
    dispose() {
      root.unmount();
      host.remove();
    },
  };
}
