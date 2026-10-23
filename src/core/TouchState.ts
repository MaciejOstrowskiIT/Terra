/** Device-independent touch intent. No DOM events or gameplay rules. */
export class TouchState {
  readonly held = new Set<string>();
  readonly pressed = new Set<string>();
  x = 0;
  z = 0;
  set(code: string, down: boolean): void {
    if (down) {
      if (!this.held.has(code)) this.pressed.add(code);
      this.held.add(code);
    } else this.held.delete(code);
  }
  move(x: number, z: number, deadZone: number): void {
    const length = Math.hypot(x, z);
    const amount = Math.max(
      0,
      Math.min(1, (length - deadZone) / (1 - deadZone)),
    );
    this.x = length ? (x / length) * amount : 0;
    this.z = length ? (z / length) * amount : 0;
    this.set("ShiftLeft", amount > 0.92);
  }
  clear(): void {
    this.held.clear();
    this.pressed.clear();
    this.x = this.z = 0;
  }
}
