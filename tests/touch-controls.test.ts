import { afterEach, expect, it, vi } from "vitest";
import { TouchControls } from "../src/ui/TouchControls";
import { TouchState } from "../src/core/TouchState";
import type { InputManager } from "../src/core/InputManager";
const layout = vi.hoisted(() => ({
  actions: null as
    import("../src/ui/react/features/touch/TouchLayout").TouchActions | null,
  update: vi.fn(),
}));
// This suite exercises pointer ownership; React rendering is covered by browser checks.
vi.mock("../src/ui/react/features/touch/TouchLayout", () => ({
  mountTouchLayout: (
    _root: unknown,
    _initial: unknown,
    actions: import("../src/ui/react/features/touch/TouchLayout").TouchActions,
  ) => {
    layout.actions = actions;
    const preference = document.createElement("label");
    const mode = document.createElement("select");
    return {
      preference,
      mode,
      update: layout.update,
      dispose() {
        preference.remove();
      },
    };
  },
}));
class ElementStub extends EventTarget {
  id = "";
  innerHTML = "";
  value = "";
  className = "";
  dataset: Record<string, string> = {};
  style = { transform: "" };
  classList = { add: vi.fn(), remove: vi.fn(), toggle: vi.fn() };
  firstElementChild = { style: { transform: "" } };
  captures = new Set<number>();
  closestResult: ElementStub | null = null;
  setAttribute() {}
  append() {}
  remove() {}
  querySelector() {
    return new ElementStub();
  }
  querySelectorAll() {
    return [];
  }
  closest() {
    return this.closestResult;
  }
  setPointerCapture(id: number) {
    this.captures.add(id);
  }
  hasPointerCapture(id: number) {
    return this.captures.has(id);
  }
  releasePointerCapture(id: number) {
    this.captures.delete(id);
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 100, height: 100 };
  }
}
function event(type: string, id: number, x = 0, y = 0) {
  const e = new Event(type, { cancelable: true });
  Object.defineProperties(e, {
    pointerId: { value: id },
    pointerType: { value: "touch" },
    clientX: { value: x },
    clientY: { value: y },
  });
  return e;
}
afterEach(() => vi.unstubAllGlobals());
it("owns joystick, camera and attack pointers independently and releases captures on cancellation", () => {
  const created: ElementStub[] = [],
    doc = new EventTarget(),
    win = new EventTarget();
  vi.stubGlobal(
    "document",
    Object.assign(doc, {
      body: new ElementStub(),
      createElement: () => {
        const el = new ElementStub();
        created.push(el);
        return el;
      },
    }),
  );
  vi.stubGlobal("window", win);
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: true }),
  );
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
  const touch = new TouchState(),
    look = vi.fn(),
    attackEnd = vi.fn(),
    secondary = vi.fn();
  const input = {
    touch,
    active: true,
    suspended: false,
    externalOverlay: false,
    useKey: "KeyF",
    lock: vi.fn(),
    touchLook: look,
    onAttackEnd: attackEnd,
    onSecondary: secondary,
  } as unknown as InputManager;
  const canvas = new ElementStub();
  const controls = new TouchControls(
    input,
    canvas as unknown as HTMLCanvasElement,
  );
  const root = created[0],
    stick = new ElementStub(),
    attack = new ElementStub();
  stick.dataset.control = "move";
  attack.dataset.control = "Mouse0";
  root.closestResult = stick;
  root.dispatchEvent(event("pointerdown", 1, 50, 0));
  canvas.dispatchEvent(event("pointerdown", 2, 100, 100));
  root.closestResult = attack;
  root.dispatchEvent(event("pointerdown", 3));
  expect(touch.z).toBe(-1);
  expect(touch.held.has("Mouse0")).toBe(true);
  doc.dispatchEvent(event("pointermove", 2, 120, 110));
  expect(look).toHaveBeenCalledWith(20, 10);
  doc.dispatchEvent(event("pointerup", 3));
  expect(attackEnd).toHaveBeenCalledTimes(1);
  expect(touch.held.has("Mouse0")).toBe(false);
  expect(touch.z).toBe(-1);
  expect(canvas.hasPointerCapture(2)).toBe(true);
  doc.dispatchEvent(event("pointercancel", 1));
  expect(touch.z).toBe(0);
  expect(touch.held.has("ShiftLeft")).toBe(false);
  win.dispatchEvent(new Event("resize"));
  expect(canvas.hasPointerCapture(2)).toBe(false);
  const block = new ElementStub();
  block.dataset.control = "Mouse2";
  root.closestResult = block;
  root.dispatchEvent(event("pointerdown", 4));
  controls.reset();
  expect(secondary).not.toHaveBeenCalled();
  expect(touch.held.size).toBe(0);
  root.closestResult = attack;
  root.dispatchEvent(event("pointerdown", 6));
  doc.dispatchEvent(event("pointercancel", 6));
  expect(touch.pressed.has("Mouse0")).toBe(false);
  controls.dispose();
  root.dispatchEvent(event("pointerdown", 5));
  expect(touch.held.size).toBe(0);
});

it("keeps hybrid input available and restores canvas focus when preferences change", () => {
  const doc = new EventTarget();
  const body = new ElementStub();
  vi.stubGlobal(
    "document",
    Object.assign(doc, { body, createElement: () => new ElementStub() }),
  );
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("matchMedia", () =>
    Object.assign(new EventTarget(), { matches: true }),
  );
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
  const input = {
    active: true,
    touch: new TouchState(),
    release: vi.fn(),
    focusGame: vi.fn(),
    resumeAfterOverlay: vi.fn(),
  } as unknown as InputManager;
  const controls = new TouchControls(
    input,
    new ElementStub() as unknown as HTMLCanvasElement,
  );
  controls.keyboard();
  expect(body.classList.toggle).toHaveBeenCalledWith("keyboard-touch", true);
  layout.actions!.mode("hybrid");
  expect(controls.enabled).toBe(true);
  expect(controls.mode).toBe("hybrid");
  expect(input.focusGame).toHaveBeenCalledOnce();
  expect(input.resumeAfterOverlay).toHaveBeenCalledOnce();
  expect(layout.update).toHaveBeenLastCalledWith({
    mode: "hybrid",
    sensitivity: 1,
    deadZone: 0.14,
  });
  layout.actions!.mode("mouse");
  expect(controls.enabled).toBe(false);
  expect(body.classList.toggle).toHaveBeenCalledWith("keyboard-touch", false);
  controls.dispose();
});
