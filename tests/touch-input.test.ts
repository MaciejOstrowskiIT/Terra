import { describe, expect, it } from "vitest";
import { TouchState } from "../src/core/TouchState";
import { PlayerController } from "../src/player/PlayerController";
import type { InputManager } from "../src/core/InputManager";

describe("touch input intent", () => {
  it("applies a radial dead zone and clamps diagonal movement to unit length", () => {
    const state = new TouchState();
    state.move(0.05, 0.05, 0.14);
    expect(state.x).toBe(0);
    expect(state.z).toBe(0);
    state.move(2, -2, 0.14);
    expect(Math.hypot(state.x, state.z)).toBeCloseTo(1);
    expect(state.z).toBeLessThan(0);
    expect(state.held.has("ShiftLeft")).toBe(true);
    state.move(0.4, 0, 0.14);
    expect(state.x).toBeCloseTo((0.4 - 0.14) / 0.86);
    expect(state.held.has("ShiftLeft")).toBe(false);
  });
  it("keeps simultaneous movement, attack and jump independent, with one edge per press", () => {
    const state = new TouchState();
    state.move(0.3, -0.8, 0.14);
    state.set("Mouse0", true);
    state.set("Space", true);
    state.pressed.delete("Mouse0");
    state.set("Mouse0", true);
    expect(state.pressed.has("Mouse0")).toBe(false);
    state.set("Space", false);
    expect(state.held.has("Mouse0")).toBe(true);
    expect(state.z).toBeLessThan(0);
    state.clear();
    expect(state.held.size).toBe(0);
    expect(state.pressed.size).toBe(0);
    expect(state.x).toBe(0);
    expect(state.z).toBe(0);
  });
  it("feeds the existing movement controller without keyboard events", () => {
    const touch = new TouchState();
    touch.move(0.6, -0.7, 0.14);
    touch.set("Space", true);
    const input = {
      touch,
      down: (code: string) => touch.held.has(code),
      consume: (code: string) => {
        const pressed = touch.pressed.has(code);
        touch.pressed.delete(code);
        return pressed;
      },
    } as InputManager;
    const movement = PlayerController.readInput(input);
    expect(movement.x).toBe(touch.x);
    expect(movement.z).toBe(touch.z);
    expect(movement.jump).toBe(true);
    expect(movement.ascend).toBe(true);
    expect(PlayerController.readInput(input).jump).toBe(false);
    touch.set("KeyC", true);
    expect(PlayerController.readInput(input).dive).toBe(true);
  });
});
