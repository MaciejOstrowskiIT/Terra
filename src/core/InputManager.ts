import { gameKeyCode } from "./InputKey";
import { TouchState } from "./TouchState";
import { TouchControls } from "../ui/TouchControls";

/** One input owner shared by first-person and debug flight. */
export class InputManager {
  readonly touch = new TouchState();
  private readonly touchControls: TouchControls;
  private held = new Set<string>();
  private pressed = new Set<string>();
  private abort = new AbortController();
  private drag = false;
  private dx = 0;
  private dy = 0;
  private wheel = 0;
  private requestedLock = false;
  private rightHeld = false;
  private rightDistance = 0;
  private escapeHeld = false;
  private resumeOnEscapeUp = false;
  suspended = false;
  externalOverlay = false;
  /** Shared guard for mouse, touch, canvas clicks and overlay resume. */
  canEnter: () => boolean = () => true;
  useKey = "KeyF";
  lookMode: "normal" | "swap-90" | "swap-270" | "swap" = "normal";
  invertX = false;
  invertY = false;
  onToggleInventory: () => void = () => {};
  onToggleSkills: () => void = () => {};
  onToggleBuilding: () => void = () => {};
  onSecondary: () => void = () => {};
  onCloseInventory: () => boolean = () => false;
  onEscape: () => boolean = () => false;
  onToggleFly: () => void = () => {};
  onActiveChange: (active: boolean) => void = () => {};
  onAttackEnd: () => void = () => {};

  constructor(private canvas: HTMLCanvasElement) {
    try {
      const key = localStorage.getItem("terra-use-key");
      if (key && ["KeyF", "KeyG", "KeyQ"].includes(key)) this.useKey = key;
      const mode =
        new URLSearchParams(location.search).get("lookMode") ||
        localStorage.getItem("terra-look-mode");
      if (mode && ["normal", "swap-90", "swap-270", "swap"].includes(mode))
        this.lookMode = mode as any;
      const invX =
        new URLSearchParams(location.search).get("invertX") ??
        localStorage.getItem("terra-invert-x");
      if (invX !== null) this.invertX = invX === "true" || invX === "1";
      const invY =
        new URLSearchParams(location.search).get("invertY") ??
        localStorage.getItem("terra-invert-y");
      if (invY !== null) this.invertY = invY === "true" || invY === "1";
    } catch {}
    canvas.tabIndex = 0;
    this.touchControls = new TouchControls(this, canvas);
    const opts = { signal: this.abort.signal };
    document.addEventListener(
      "keydown",
      (e) => {
        const code = gameKeyCode(e);
        if (!this.canEnter()) return;
        if (this.externalOverlay) return;
        if (code === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (e.repeat || this.escapeHeld) return;
          this.escapeHeld = true;
          if (!this.onEscape() && !this.onCloseInventory()) {
            this.release();
          }
          return;
        }
        if (code === "Tab") {
          e.preventDefault();
          if (!e.repeat) this.onToggleInventory();
          return;
        }
        if (code === "KeyK" && !this.editing(e.target)) {
          e.preventDefault();
          if (!e.repeat) this.onToggleSkills();
          return;
        }
        if (this.suspended) return;
        if (this.editing(e.target)) return;
        if (code === "KeyB") {
          e.preventDefault();
          if (!e.repeat) this.onToggleBuilding();
          return;
        }
        if (code === "F3") {
          e.preventDefault();
          if (!e.repeat) {
            this.clear();
            this.onToggleFly();
          }
          return;
        }
        if (!this.active) return;
        if (/^(Key[WASD]|Space|ShiftLeft|ShiftRight)$/.test(code))
          this.touchControls.keyboard();
        if (
          code === this.useKey ||
          [
            "Space",
            "KeyC",
            "ShiftLeft",
            "ShiftRight",
            "KeyW",
            "KeyA",
            "KeyS",
            "KeyD",
            "KeyE",
            "AltLeft",
            "KeyF",
            "KeyR",
            "KeyV",
            "PageUp",
            "PageDown",
            "Minus",
            "Equal",
            "NumpadAdd",
            "NumpadSubtract",
          ].includes(code) ||
          /^(Digit|Numpad)[1-6]$/.test(code)
        )
          e.preventDefault();
        if (!this.held.has(code) && !e.repeat) this.pressed.add(code);
        this.held.add(code);
      },
      opts,
    );
    document.addEventListener(
      "keyup",
      (e) => {
        const code = gameKeyCode(e);
        this.held.delete(code);
        if (code === "Escape") {
          this.escapeHeld = false;
          this.resumeOnEscapeUp = false;
        }
      },
      opts,
    );
    document.addEventListener(
      "mousemove",
      (e) => {
        if (this.rightHeld)
          this.rightDistance += Math.abs(e.movementX) + Math.abs(e.movementY);
        if (
          this.editing(e.target) ||
          (!this.locked &&
            !(this.drag && (e.buttons & 2) !== 0 && e.target === canvas))
        )
          return;

        let mx = e.movementX;
        let my = e.movementY;

        if (this.lookMode === "swap") {
          const tmp = mx;
          mx = my;
          my = tmp;
        } else if (this.lookMode === "swap-90") {
          const tmp = mx;
          mx = my;
          my = -tmp;
        } else if (this.lookMode === "swap-270") {
          const tmp = mx;
          mx = -my;
          my = tmp;
        }

        if (this.invertX) mx = -mx;
        if (this.invertY) my = -my;

        this.dx += mx;
        this.dy += my;
      },
      opts,
    );
    document.addEventListener(
      "pointerlockchange",
      () => {
        console.log("[POINTER LOCK CHANGE]", {
          locked: this.locked,
          requestedLock: this.requestedLock,
          suspended: this.suspended,
          active: this.active,
          pointerLockElement: document.pointerLockElement?.id,
        });
        if (this.locked && !this.requestedLock) {
          document.exitPointerLock();
          return;
        }
        this.requestedLock = this.locked;
        // A late unlock event from opening an overlay must not pause a game
        // that has already resumed through the mouse-drag fallback.
        if (this.locked) this.drag = false;
        this.clear();
        this.activeChanged(this.active);
        this.updateHint();
      },
      opts,
    );
    document.addEventListener("pointerlockerror", () => this.fallback(), opts);
    window.addEventListener(
      "blur",
      () => {
        this.escapeHeld = false;
        this.clear();
        if (this.drag) this.release();
      },
      opts,
    );
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) this.release();
      },
      opts,
    );
    canvas.addEventListener("click", () => this.lock(), opts);
    canvas.addEventListener(
      "mousedown",
      (e) => {
        if (e.button === 0 && this.active) {
          e.preventDefault();
          if (!this.held.has("Mouse0")) this.pressed.add("Mouse0");
          this.held.add("Mouse0");
        }
        if (e.button === 2 && this.active) {
          this.held.add("Mouse2");
          this.rightHeld = true;
          this.rightDistance = 0;
        }
      },
      opts,
    );
    document.addEventListener(
      "mouseup",
      (e) => {
        if (e.button === 0 && this.held.delete("Mouse0")) this.onAttackEnd();
        if (e.button === 2 && this.rightHeld) {
          this.held.delete("Mouse2");
          this.rightHeld = false;
          if (this.rightDistance < 7) this.onSecondary();
        }
      },
      opts,
    );
    canvas.addEventListener(
      "contextmenu",
      (e) => {
        if (this.active) e.preventDefault();
      },
      opts,
    );
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        this.wheel += e.deltaY;
      },
      { ...opts, passive: false },
    );
    document.addEventListener(
      "focusin",
      (e) => {
        if (this.editing(e.target)) this.clear();
      },
      opts,
    );
  }

  private editing(target: EventTarget | null): boolean {
    return (
      target instanceof HTMLElement &&
      Boolean(
        target.closest(
          'input,textarea,select,[contenteditable="true"],#developer-panel,#gathering-hud,#inventory-screen,#building-hud,#building-confirmation,#container-screen,#world-exploration-map',
        ),
      )
    );
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  get active(): boolean {
    return this.canEnter() && !this.suspended && (this.locked || this.drag);
  }

  down(code: string): boolean {
    return this.held.has(code) || this.touch.held.has(code);
  }

  consume(code: string): boolean {
    const value = this.pressed.has(code) || this.touch.pressed.has(code);
    this.touch.pressed.delete(code);
    this.pressed.delete(code);
    return value;
  }

  consumeLook(): {
    x: number;
    y: number;
  } {
    const value = { x: this.dx, y: this.dy };
    this.dx = 0;
    this.dy = 0;
    return value;
  }

  touchLook(x: number, y: number): void {
    this.dx += this.invertX ? -x : x;
    this.dy += this.invertY ? -y : y;
  }

  consumeWheel(): number {
    const value = this.wheel;
    this.wheel = 0;
    return value;
  }

  private activeChanged(active: boolean): void {
    document.body.classList.toggle("touch-playing", active);
    this.onActiveChange(active);
  }

  onLookHintChange: (text: string) => void = () => {};
  private updateHint(): void {
    this.onLookHintChange(
      this.drag ? "RMB DRAG: LOOK · ESC: RELEASE" : "ESC TO RELEASE",
    );
  }

  private fallback(): void {
    if (!this.requestedLock || this.locked) return;
    this.requestedLock = false;
    this.drag = true;
    this.clear();
    this.activeChanged(true);
    this.updateHint();
  }

  lock(retryCapture = false): void {
    if (!this.canEnter()) return;
    if (this.touchControls.enabled) {
      if (!this.suspended && !this.externalOverlay && !this.active) {
        this.focusGame();
        this.drag = true;
        this.activeChanged(true);
      }
      return;
    }
    if (
      this.locked ||
      this.requestedLock ||
      this.suspended ||
      this.externalOverlay
    )
      return;
    this.requestedLock = true;
    this.canvas.focus({ preventScroll: true });
    try {
      const result = this.canvas.requestPointerLock();
      if (result) void result.catch(() => this.fallback());
    } catch {
      this.fallback();
    }
  }

  focusGame(): void {
    this.canvas.focus({ preventScroll: true });
  }

  externalEscapeHeld(): void {
    this.escapeHeld = true;
  }

  resumeAfterOverlay(): void {
    if (!this.canEnter()) return;

    this.suspended = false;
    this.clear();
    this.focusGame();

    // Po Escape nie wymuszamy Pointer Lock.
    // Pozostajemy w trybie oczekiwania na kliknięcie.
    if (this.escapeHeld) {
      this.drag = false;
      this.activeChanged(false);
      this.updateHint();
      return;
    }

    // Zamknięcie przyciskiem X może bezpośrednio
    // odzyskać sterowanie, jeśli przeglądarka pozwoli.
    this.drag = false;
    this.lock(true);
  }

  clear(): void {
    const attacking = this.held.has("Mouse0");
    this.touchControls.reset();
    this.held.clear();
    this.pressed.clear();
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
    this.rightHeld = false;
    if (attacking) this.onAttackEnd();
  }

  release(): void {
    this.resumeOnEscapeUp = false;
    this.requestedLock = false;
    this.drag = false;
    this.clear();
    if (this.locked) document.exitPointerLock();
    this.activeChanged(false);
  }

  dispose(): void {
    this.release();
    this.touchControls.dispose();
    this.abort.abort();
  }
}
