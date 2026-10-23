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
  private sensitivity = 1;
  private deadZone = 0.14;
  enabled = false;
  mode: "auto" | "touch" | "mouse" = "auto";
  constructor(
    private input: InputManager,
    canvas: HTMLCanvasElement,
  ) {
    this.root.id = "touch-controls";
    this.root.innerHTML = `<div class="touch-tools"><button data-action="inventory" aria-label="Open inventory">▣<small>Pack</small></button><button data-action="building">⌂<small>Build</small></button><button data-action="skills">☆<small>Skills</small></button><button data-action="pause">Ⅱ<small>Menu</small></button><details class="touch-preferences"><summary aria-label="Touch settings">⚙</summary><label>Look sensitivity<input type="range" min="0.3" max="3" step="0.1" value="1" data-pref="sensitivity"></label><label>Joystick dead zone<input type="range" min="0.05" max="0.4" step="0.01" value="0.14" data-pref="deadZone"></label></details></div><div class="touch-stick" role="group" aria-label="Movement joystick; push fully to sprint" data-control="move"><span></span></div><div class="touch-actions">${[
      ["Mouse0", "Attack"],
      ["KeyE", "Interact"],
      ["Space", "Jump"],
      ["AltLeft", "Dodge"],
      ["KeyC", "Crouch / Dive"],
      ["Mouse2", "Block"],
    ]
      .map(
        ([code, label]) =>
          `<button data-control="${code}" aria-label="${label}">${label}</button>`,
      )
      .join("")}</div>`;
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
    this.root
      .querySelector('[data-control="KeyE"]')!
      .setAttribute("data-control", "interact");
    const opts = { signal: this.abort.signal };
    const update = () => {
      this.enabled =
        this.mode === "touch" || (this.mode === "auto" && this.media.matches);
      document.body.classList.toggle("touch-input", this.enabled);
      if (!this.enabled) this.reset();
    };
    this.media.addEventListener("change", update, opts);
    const mode = document.createElement("select");
    mode.setAttribute("aria-label", "Input mode");
    mode.innerHTML =
      '<option value="auto">Automatic input</option><option value="touch">Touch controls</option><option value="mouse">Mouse / keyboard</option>';
    const preference = document.createElement("label");
    preference.className = "input-mode-choice";
    preference.append(mode);
    document.body.append(preference);
    try {
      const saved = localStorage.getItem("terra-input-mode");
      if (saved === "touch" || saved === "mouse") this.mode = saved;
    } catch {}
    mode.value = this.mode;
    mode.addEventListener(
      "change",
      () => {
        this.input.release();
        this.mode = mode.value as typeof this.mode;
        try {
          localStorage.setItem("terra-input-mode", this.mode);
        } catch {}
        update();
      },
      opts,
    );
    this.abort.signal.addEventListener("abort", () => preference.remove(), {
      once: true,
    });
    update();
    for (const field of this.root.querySelectorAll<HTMLInputElement>(
      "[data-pref]",
    )) {
      field.value = String(
        field.dataset.pref === "sensitivity" ? this.sensitivity : this.deadZone,
      );
      field.addEventListener(
        "input",
        () => {
          if (field.dataset.pref === "sensitivity")
            this.sensitivity = Number(field.value);
          else this.deadZone = Number(field.value);
          try {
            localStorage.setItem(
              "terra-touch",
              JSON.stringify({
                sensitivity: this.sensitivity,
                deadZone: this.deadZone,
              }),
            );
          } catch {}
        },
        opts,
      );
    }
    this.root.addEventListener(
      "click",
      (e) => {
        const action = (e.target as HTMLElement).closest<HTMLElement>(
          "[data-action]",
        )?.dataset.action;
        if (action === "inventory") input.onToggleInventory();
        if (action === "building") input.onToggleBuilding();
        if (action === "skills") input.onToggleSkills();
        if (action === "pause") input.release();
      },
      opts,
    );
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
    this.root.remove();
    document.body.classList.remove("touch-input");
  }
}
