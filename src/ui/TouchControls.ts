import { isInputMode, touchEnabled, type InputMode } from "../core/InputMode";
import { mountTouchLayout } from "./react/features/touch/TouchLayout";
import type { InputManager } from "../core/InputManager";

/** Owns each pointer independently; captures never migrate between controls. */
export class TouchControls {
  private readonly root = document.createElement("div");
  private readonly abort = new AbortController();
  private readonly pointers = new Map<
    number,
    { element: HTMLElement; kind: string; x: number; y: number }
  >();
  private readonly media = matchMedia("(any-pointer: coarse)");
  private presentation: ReturnType<typeof mountTouchLayout>;
  private sensitivity = 1;
  private deadZone = 0.14;
  enabled = false;
  mode: InputMode = "auto";
  private keyboardInUse = false;
  constructor(
    private input: InputManager,
    canvas: HTMLCanvasElement,
  ) {
    this.root.id = "touch-controls";

    document.body.append(this.root);
    try {
      const saved = JSON.parse(
        localStorage.getItem("terra-touch") || "{}",
      ) as Record<string, number>;
      if (Number.isFinite(saved.sensitivity))
        this.sensitivity = Math.max(0.3, Math.min(3, saved.sensitivity));
      if (Number.isFinite(saved.deadZone))
        this.deadZone = Math.max(0.05, Math.min(0.4, saved.deadZone));
    } catch {
      /* Defaults also work in private browsing. */
    }
    try {
      const saved = localStorage.getItem("terra-input-mode");
      if (isInputMode(saved)) this.mode = saved;
    } catch {}
    this.presentation = mountTouchLayout(this.root, this.preferences(), {
      mode: (mode) => {
        const resume = input.active;
        input.release();
        this.mode = mode;
        this.keyboardInUse = false;
        try {
          localStorage.setItem("terra-input-mode", mode);
        } catch {}
        this.updateMode();
        this.presentation.update(this.preferences());
        input.focusGame();
        if (resume) input.resumeAfterOverlay();
      },
      preference: (name, value) => {
        this[name] =
          name === "sensitivity"
            ? Math.max(0.3, Math.min(3, value))
            : Math.max(0.05, Math.min(0.4, value));
        try {
          localStorage.setItem(
            "terra-touch",
            JSON.stringify({
              sensitivity: this.sensitivity,
              deadZone: this.deadZone,
            }),
          );
        } catch {}
        this.presentation.update(this.preferences());
      },
      action: (action) => {
        if (action === "inventory") input.onToggleInventory();
        if (action === "building") input.onToggleBuilding();
        if (action === "skills") input.onToggleSkills();
        if (action === "pause") input.release();
      },
    });
    const opts = { signal: this.abort.signal };
    this.media.addEventListener("change", () => this.updateMode(), opts);
    this.updateMode();
    const start = (e: PointerEvent) => {
      if (
        e.pointerType !== "touch" ||
        !this.enabled ||
        input.suspended ||
        input.externalOverlay
      )
        return;
      const element =
        e.currentTarget === canvas
          ? canvas
          : (e.target as HTMLElement).closest<HTMLElement>("[data-control]");
      if (!element) return;
      const control = element === canvas ? "look" : element.dataset.control!;
      const kind = control === "interact" ? "Interact" : control;
      if (kind === "move" && this.mode === "auto" && this.keyboardInUse) {
        this.keyboardInUse = false;
        this.updateMode();
      }
      if ([...this.pointers.values()].some((p) => p.kind === kind)) return;
      e.preventDefault();
      input.lock();
      element.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, {
        element,
        kind,
        x: e.clientX,
        y: e.clientY,
      });
      if (kind !== "look" && kind !== "move") input.touch.set(kind, true);
      element.classList.add("touch-held");
      if (kind === "move") this.move(e);
    };
    canvas.addEventListener("pointerdown", start, opts);
    this.root.addEventListener("pointerdown", start, opts);
    document.addEventListener("pointermove", (e) => this.move(e), {
      ...opts,
      passive: false,
    });
    document.addEventListener("pointerup", (e) => this.end(e.pointerId), opts);
    document.addEventListener(
      "pointercancel",
      (e) => this.end(e.pointerId, true),
      opts,
    );
    document.addEventListener(
      "lostpointercapture",
      (e) => this.end(e.pointerId, true),
      opts,
    );
    window.addEventListener("resize", () => this.reset(), opts);
    window.addEventListener("blur", () => this.reset(), opts);
  }
  private preferences() {
    return {
      mode: this.mode,
      sensitivity: this.sensitivity,
      deadZone: this.deadZone,
    };
  }
  private updateMode(): void {
    this.enabled = touchEnabled(this.mode, this.media.matches);
    document.body.classList.toggle("touch-input", this.enabled);
    document.body.classList.toggle(
      "keyboard-touch",
      this.enabled && (this.mode === "hybrid" || this.keyboardInUse),
    );
    if (!this.enabled) this.reset();
  }
  keyboard(): void {
    if (this.mode !== "auto" || !this.media.matches || this.keyboardInUse)
      return;
    this.keyboardInUse = true;
    this.updateMode();
  }
  private move(e: PointerEvent): void {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    if (!this.input.active) {
      this.reset();
      return;
    }
    if (p.kind === "look")
      this.input.touchLook(
        (e.clientX - p.x) * this.sensitivity,
        (e.clientY - p.y) * this.sensitivity,
      );
    if (p.kind === "move") {
      const r = p.element.getBoundingClientRect(),
        radius = r.width / 2;
      const x = (e.clientX - r.left - radius) / radius,
        z = (e.clientY - r.top - radius) / radius;
      this.input.touch.move(x, z, this.deadZone);
      const scale = Math.max(1, Math.hypot(x, z));
      (p.element.firstElementChild as HTMLElement).style.transform =
        `translate(${(x / scale) * radius * 0.55}px,${(z / scale) * radius * 0.55}px)`;
    }
    p.x = e.clientX;
    p.y = e.clientY;
  }
  private end(id: number, cancelled = false): void {
    const p = this.pointers.get(id);
    if (!p) return;
    this.pointers.delete(id);
    p.element.classList.remove("touch-held");
    if (p.kind === "move") {
      this.input.touch.move(0, 0, this.deadZone);
      (p.element.firstElementChild as HTMLElement).style.transform = "";
    } else if (p.kind !== "look") {
      this.input.touch.set(p.kind, false);
      if (cancelled) this.input.touch.pressed.delete(p.kind);
      if (p.kind === "Mouse0") this.input.onAttackEnd();
      if (p.kind === "Mouse2" && !cancelled) this.input.onSecondary();
    }
    if (p.element.hasPointerCapture(id)) p.element.releasePointerCapture(id);
  }
  reset(): void {
    for (const id of this.pointers.keys()) this.end(id, true);
    this.input.touch.clear();
  }
  dispose(): void {
    this.reset();
    this.abort.abort();
    this.presentation.dispose();
    this.root.remove();
    document.body.classList.remove("touch-input", "keyboard-touch");
  }
}
