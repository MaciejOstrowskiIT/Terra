import { afterEach, expect, it, vi } from "vitest";
import { InputManager } from "../src/core/InputManager";
import { PlayerController } from "../src/player/PlayerController";
import { isInputMode, touchEnabled } from "../src/core/InputMode";
import { gameKeyCode } from "../src/core/InputKey";

vi.mock("../src/ui/TouchControls", () => ({
  TouchControls: class {
    enabled = true;
    keyboard = vi.fn();
    reset() {}
    dispose() {}
  },
}));
afterEach(() => vi.unstubAllGlobals());
it("supports explicit keyboard plus touch look without requiring pointer lock", () => {
  const canvas = Object.assign(new EventTarget(), {
    focus: vi.fn(),
    tabIndex: 0,
  });
  const doc = Object.assign(new EventTarget(), {
    pointerLockElement: null,
    body: { classList: { toggle: vi.fn() } },
  });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("localStorage", { getItem: () => null });
  vi.stubGlobal("location", { search: "" });
  const input = new InputManager(canvas as unknown as HTMLCanvasElement);
  input.lock();
  expect(canvas.focus).toHaveBeenCalledOnce();
  expect(input.active).toBe(true);
  const down = new Event("keydown", { cancelable: true });
  Object.defineProperties(down, {
    code: { value: "KeyW" },
    repeat: { value: false },
  });
  doc.dispatchEvent(down);
  expect(PlayerController.readInput(input).z).toBe(-1);
  expect(down.defaultPrevented).toBe(true);
  const up = new Event("keyup");
  Object.defineProperty(up, "code", { value: "KeyW" });
  doc.dispatchEvent(up);
  expect(PlayerController.readInput(input).z).toBe(0);
  input.suspended = true;
  doc.dispatchEvent(down);
  expect(input.down("KeyW")).toBe(false);
  input.dispose();
});
it("retains old input preferences and offers a hybrid mode on either pointer type", () => {
  for (const mode of ["auto", "touch", "mouse", "hybrid"])
    expect(isInputMode(mode)).toBe(true);
  expect(isInputMode("keyboard-script")).toBe(false);
  expect(touchEnabled("hybrid", false)).toBe(true);
  expect(touchEnabled("hybrid", true)).toBe(true);
  expect(touchEnabled("mouse", true)).toBe(false);
  expect(touchEnabled("auto", true)).toBe(true);
  expect(touchEnabled("auto", false)).toBe(false);
});
it("normalizes Android keyboard-cover events without overriding real physical key codes", () => {
  const key = (value: string, location = 0, code = "Unidentified") =>
    gameKeyCode({ key: value, code, location });
  expect(key("w")).toBe("KeyW");
  expect(key("W", 0, "")).toBe("KeyW");
  expect(key("z", 0, "KeyW")).toBe("KeyW");
  expect(key("Shift", 2)).toBe("ShiftRight");
  expect(key(" ")).toBe("Space");
  expect(key("1")).toBe("Digit1");
  expect(key("+", 3)).toBe("NumpadAdd");
  expect(key("Escape")).toBe("Escape");
});
