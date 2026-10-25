import { expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import GUI, {
  Controller,
  OptionController,
  ColorController,
  NumberController,
} from "lil-gui";
import { SettingsModel } from "../src/ui/react/features/settings/SettingsModel";
import { SettingsTree } from "../src/ui/react/features/settings/SettingsWorkspace";

function folder(title: string, closed = false): GUI {
  const gui = {
    _title: title,
    _closed: closed,
    _hidden: false,
    controllers: [] as Controller[],
    folders: [] as GUI[],
    parent: undefined as GUI | undefined,
    controllersRecursive(): Controller[] {
      return [
        ...this.controllers,
        ...this.folders.flatMap((f) => f.controllersRecursive()),
      ];
    },
    open(open = true) {
      this._closed = !open;
    },
  };
  return gui as unknown as GUI;
}
function control(
  gui: GUI,
  name: string,
  value: unknown,
  prototype = Controller.prototype,
) {
  const object = { value };
  const controller = Object.assign(Object.create(prototype) as Controller, {
    parent: gui,
    _name: name,
    _disabled: false,
    _hidden: false,
    property: name,
    object,
    domElement: { className: "controller" },
    getValue: vi.fn(() => object.value),
    listen: vi.fn(),
  });
  gui.controllers.push(controller);
  return { controller, object };
}
function child(gui: GUI, title: string, closed = true) {
  const result = folder(title, closed);
  result.parent = gui;
  gui.folders.push(result);
  return result;
}
function tree(model: SettingsModel, terms: string[] = []) {
  return renderToStaticMarkup(
    createElement(SettingsTree, {
      gui: model.gui,
      model,
      terms,
      path: "",
      root: true,
      catalog: model.catalog.getSnapshot(),
    }),
  );
}

it("publishes only the changed active control, preserving unrelated and tree snapshots", () => {
  const gui = folder("Settings");
  const a = control(gui, "Wind", 1),
    b = control(gui, "Clouds", 2);
  const model = new SettingsModel(gui);
  const left = model.control(a.controller),
    right = model.control(b.controller);
  const onLeft = vi.fn(),
    onRight = vi.fn(),
    onTree = vi.fn();
  const offLeft = left.subscribe(onLeft),
    offRight = right.subscribe(onRight);
  model.catalog.subscribe(onTree);
  const rootSnapshot = model.folder(gui).getSnapshot(),
    rightSnapshot = right.getSnapshot();
  a.object.value = 3;
  model.sync();
  model.sync();
  expect(onLeft).toHaveBeenCalledOnce();
  expect(onRight).not.toHaveBeenCalled();
  expect(onTree).not.toHaveBeenCalled();
  expect(right.getSnapshot()).toBe(rightSnapshot);
  expect(model.folder(gui).getSnapshot()).toBe(rootSnapshot);
  expect(left.getSnapshot().value).toBe(3);
  offLeft();
  offRight();
  model.dispose();
});

it("does not read inactive telemetry, resynchronizes on mount and cleans removed controls", () => {
  const gui = folder("Settings"),
    sub = child(gui, "Diagnostics");
  const c = control(sub, "FPS", 100);
  const model = new SettingsModel(gui);
  for (let i = 0; i < 100; i++) {
    c.object.value = i;
    model.sync();
  }
  expect(c.controller.getValue).not.toHaveBeenCalled();
  const cell = model.control(c.controller),
    listener = vi.fn();
  const unsubscribe = cell.subscribe(listener);
  expect(cell.getSnapshot().value).toBe(99);
  c.object.value = 120;
  model.sync();
  expect(listener).toHaveBeenCalledOnce();
  unsubscribe();
  c.object.value = 140;
  model.sync();
  const resubscribe = cell.subscribe(listener);
  expect(cell.getSnapshot().value).toBe(140);
  sub.controllers.splice(0);
  model.sync();
  c.object.value = 160;
  model.sync();
  expect(cell.getSnapshot().value).toBe(140);
  resubscribe();
  model.dispose();
});

it("lazy-renders closed folders and finds their settings without changing saved open state", () => {
  const gui = folder("Settings"),
    sub = child(gui, "Weather");
  control(sub, "Storm intensity", 0.5);
  const model = new SettingsModel(gui);
  expect(tree(model)).toContain("Weather");
  expect(tree(model)).not.toContain('aria-label="Storm intensity"');
  expect(tree(model, ["storm"])).toContain('aria-label="Storm intensity"');
  expect(sub._closed).toBe(true);
  sub.open();
  model.sync();
  expect(tree(model)).toContain('aria-label="Storm intensity"');
  sub.close = () => {
    sub._closed = true;
    return sub;
  };
  sub.close();
  model.sync();
  expect(tree(model)).not.toContain('aria-label="Storm intensity"');
  model.dispose();
});

it("detects late registration, renaming, visibility and dynamic option/numeric changes", () => {
  const gui = folder("Settings"),
    model = new SettingsModel(gui);
  const revision = model.catalog.getSnapshot();
  const sub = child(gui, "Graphics", false);
  const c = control(sub, "Quality", 1, OptionController.prototype);
  const options = { _names: ["Low", "High"], _values: [1, 2] };
  Object.assign(c.controller, options);
  model.sync();
  expect(model.catalog.getSnapshot()).toBeGreaterThan(revision);
  const cell = model.control(c.controller),
    changed = vi.fn(),
    stop = cell.subscribe(changed);
  Object.assign(c.controller, {
    _name: "Detail quality",
    _disabled: true,
    _hidden: true,
  });
  options._names.push("Ultra");
  options._values.push(3);
  model.sync();
  expect(cell.getSnapshot()).toMatchObject({
    name: "Detail quality",
    disabled: true,
    hidden: true,
    names: ["Low", "High", "Ultra"],
  });
  expect(changed).toHaveBeenCalledOnce();
  const number = control(sub, "Speed", 1, NumberController.prototype);
  Object.assign(number.controller, { _min: 0, _max: 10, _step: 0.5 });
  model.sync();
  expect(model.control(number.controller).getSnapshot()).toMatchObject({
    min: 0,
    max: 10,
    step: 0.5,
  });
  stop();
  model.dispose();
});

it("detects in-place color edits, leaves unchanged NaN stable and stops after disposal", () => {
  const gui = folder("Settings");
  const color = control(
    gui,
    "Sky",
    { hex: "#112233" },
    ColorController.prototype,
  );
  const input = { value: "#112233" };
  Object.assign(color.controller, {
    $input: input,
    updateDisplay: () => {
      input.value = (color.object.value as { hex: string }).hex;
    },
  });
  const nan = control(gui, "Unknown", Number.NaN);
  const model = new SettingsModel(gui),
    cell = model.control(color.controller),
    nanCell = model.control(nan.controller);
  const changed = vi.fn(),
    nanChanged = vi.fn();
  const off = cell.subscribe(changed),
    offNan = nanCell.subscribe(nanChanged);
  (color.object.value as { hex: string }).hex = "#abcdef";
  model.sync();
  model.sync();
  expect(cell.getSnapshot().color).toBe("#abcdef");
  expect(changed).toHaveBeenCalledOnce();
  expect(nanChanged).not.toHaveBeenCalled();
  off();
  offNan();
  model.dispose();
  model.sync();
  expect(color.controller.listen).toHaveBeenCalledOnce();
});
