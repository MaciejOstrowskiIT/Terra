import { afterEach, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BoundElement, uiBindings } from "../src/ui/react/bridge/UIBindings";
import { ViewStore } from "../src/ui/react/bridge/ViewStore";
import { AppShell } from "../src/ui/react/shell/AppShell";
import {
  loadingView,
  updateLoading,
} from "../src/ui/react/features/loading/LoadingOverlay";
import { readFileSync } from "node:fs";

afterEach(() =>
  updateLoading({ visible: false, retry: "", recoverable: false, report: "" }),
);
it("publishes isolated values and releases subscriptions", () => {
  const original = { value: 1 },
    store = new ViewStore(original);
  let notifications = 0;
  const unsubscribe = store.subscribe(() => notifications++);
  store.publish(original);
  expect(notifications).toBe(0);
  store.publish({ value: 2 });
  expect(notifications).toBe(1);
  unsubscribe();
  store.publish({ value: 3 });
  expect(notifications).toBe(1);
});
it("renders bound telemetry safely with independent state and attributes", () => {
  uiBindings.text("test-react-bound", "<untrusted item>");
  uiBindings.hidden("test-react-bound", true);
  uiBindings.disabled("test-react-bound", true);
  uiBindings.class("test-react-bound", "critical", true);
  uiBindings.style("test-react-bound", "transform", "scaleX(0.4)");
  uiBindings.attribute("test-react-bound", "aria-valuenow", "40");
  const html = renderToStaticMarkup(
    createElement(BoundElement, {
      as: "button",
      id: "test-react-bound",
      className: "vital",
    }),
  );
  expect(html).toContain("&lt;untrusted item&gt;");
  expect(html).toContain('class="vital critical"');
  expect(html).toContain('aria-valuenow="40"');
  expect(html).toContain("transform:scaleX(0.4)");
  expect(html).toContain('hidden=""');
  expect(html).toContain('disabled=""');
});
it("mounts stable world and combat targets in the React shell", () => {
  updateLoading({
    visible: true,
    title: "Preparing <world>",
    detail: "Collider readiness",
    report: '{"ready":false}',
  });
  const html = renderToStaticMarkup(createElement(AppShell));
  for (const id of [
    "world",
    "gui-container",
    "fps",
    "health-track",
    "stamina-track",
    "combat-action",
    "animal-target",
    "water-veil",
    "weather-cell-debug",
    "loading",
  ])
    expect(html.match(new RegExp(`id="${id}"`, "g"))).toHaveLength(1);
  expect(html).toContain("Preparing &lt;world&gt;");
  expect(html).toContain('data-startup-report="{&quot;ready&quot;:false}"');
  expect(loadingView.getSnapshot().visible).toBe(true);
});
it("keeps the engine free of rendered element lookup and UI templates", () => {
  const engine = readFileSync(
    new URL("../src/core/Engine.ts", import.meta.url),
    "utf8",
  );
  expect(engine).not.toMatch(
    /document\.(querySelector|getElementById|createElement)|\.innerHTML/,
  );
});

it("keeps concrete UI ownership outside Engine and Engine types outside settings", () => {
  const engine = readFileSync(
    new URL("../src/core/Engine.ts", import.meta.url),
    "utf8",
  );
  expect(engine).not.toMatch(
    /new (?:InventoryUI|ContainerUI|ProgressionUI|SurvivalUI|CampfireUI|StatsHUD|GatheringHUD)|settingsContext/,
  );
  expect(engine).not.toContain('from "../ui/');
  const settings = readFileSync(
    new URL("../src/ui/GameSettings.ts", import.meta.url),
    "utf8",
  );
  expect(settings).not.toContain("core/Engine");
  const api = readFileSync(
    new URL("../src/core/GameClientAPI.ts", import.meta.url),
    "utf8",
  );
  expect(api).not.toContain('from "../ui/');
});

it("keeps network-game presentation in the multiplayer UI coordinator", () => {
  const client = readFileSync(
    new URL("../src/network/MultiplayerGame.ts", import.meta.url),
    "utf8",
  );
  expect(client).not.toMatch(
    /document[.]|uiBindings|mountMultiplayerHUD|new TestToolsSettings/,
  );
  const api = readFileSync(
    new URL("../src/network/MultiplayerClientAPI.ts", import.meta.url),
    "utf8",
  );
  expect(api).not.toContain("ui/react");
});
