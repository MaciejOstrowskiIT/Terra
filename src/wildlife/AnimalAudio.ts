import type { Species } from "./AnimalRegistry";
import type { Vec3 } from "../building/BuildingRegistry";
import type { Camera, Vector3 } from "three/webgpu";
/** Procedural, asset-free positional cues. Audio starts only after a user gesture. */
export class AnimalAudio {
  private filter: BiquadFilterNode | null = null;
  private underwater = false;
  private master: GainNode | null = null;
  private volume = 0.7;
  private muted = false;
  get audioContext(): AudioContext | null {
    return this.context;
  }
  get output(): AudioNode | null {
    return this.master;
  }
  setVolume(volume: number, muted: boolean): void {
    if (volume === this.volume && muted === this.muted) return;
    this.volume = volume;
    this.muted = muted;
    if (this.master && this.context)
      this.master.gain.setTargetAtTime(
        muted ? 0 : volume,
        this.context.currentTime,
        0.15,
      );
  }
  private context: AudioContext | null = null;
  private voices = 0;
  private abort = new AbortController();
  private elapsed = 1;
  constructor() {
    const unlock = () => {
      if (!this.context) {
        this.context = new AudioContext();
        this.master = this.context.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        this.filter = this.context.createBiquadFilter();
        this.filter.type = "lowpass";
        this.filter.frequency.value = this.underwater ? 650 : 20000;
        this.master.connect(this.filter);
        this.filter.connect(this.context.destination);
      }
      if (this.context.state === "suspended")
        void this.context.resume().catch(() => {});
    };
    document.addEventListener("pointerdown", unlock, {
      signal: this.abort.signal,
    });
    document.addEventListener("keydown", unlock, { signal: this.abort.signal });
  }
  setUnderwater(value: boolean): void {
    if (value === this.underwater) return;
    this.underwater = value;
    if (this.filter && this.context)
      this.filter.frequency.setTargetAtTime(
        value ? 650 : 20000,
        this.context.currentTime,
        0.15,
      );
  }
  play(
    species: Species,
    event: "alert" | "attack" | "step" | "hit" | "death",
    position: Vec3,
    listener: Vec3,
  ): void {
    const c = this.context;
    if (
      !c ||
      c.state !== "running" ||
      this.voices >= 6 ||
      Math.hypot(
        position[0] - listener[0],
        position[1] - listener[1],
        position[2] - listener[2],
      ) > 42
    )
      return;
    const oscillator = c.createOscillator(),
      gain = c.createGain(),
      panner = c.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    panner.refDistance = 3;
    panner.maxDistance = 45;
    panner.rolloffFactor = 1.5;
    panner.positionX.value = position[0];
    panner.positionY.value = position[1] + 0.5;
    panner.positionZ.value = position[2];
    const base = { deer: 320, boar: 90, wolf: 135, rabbit: 650 }[species],
      duration =
        event === "step"
          ? 0.055
          : event === "death"
            ? 0.65
            : event === "alert" && species === "wolf"
              ? 0.8
              : 0.28;
    oscillator.type =
      event === "step"
        ? "triangle"
        : species === "boar" || species === "wolf"
          ? "sawtooth"
          : "sine";
    oscillator.frequency.setValueAtTime(
      event === "step" ? 80 : base,
      c.currentTime,
    );
    oscillator.frequency.exponentialRampToValueAtTime(
      Math.max(
        25,
        base * (event === "death" ? 0.3 : event === "alert" ? 1.5 : 0.65),
      ),
      c.currentTime + duration,
    );
    gain.gain.setValueAtTime(0, c.currentTime);
    gain.gain.linearRampToValueAtTime(
      event === "step" ? 0.025 : 0.065,
      c.currentTime + 0.015,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(panner);
    panner.connect(this.master!);
    this.voices++;
    oscillator.onended = () => {
      this.voices--;
      oscillator.disconnect();
      gain.disconnect();
      panner.disconnect();
    };
    oscillator.start();
    oscillator.stop(c.currentTime + duration);
  }
  playCombat(
    event: "swing" | "draw" | "release" | "impact",
    position: Vec3,
    listener: Vec3,
  ): void {
    const c = this.context;
    if (
      !c ||
      c.state !== "running" ||
      this.voices >= 6 ||
      Math.hypot(position[0] - listener[0], position[2] - listener[2]) > 45
    )
      return;
    const oscillator = c.createOscillator(),
      gain = c.createGain(),
      panner = c.createPanner();
    panner.panningModel = "HRTF";
    panner.refDistance = 3;
    panner.rolloffFactor = 1.5;
    panner.positionX.value = position[0];
    panner.positionY.value = position[1];
    panner.positionZ.value = position[2];
    const frequency = { swing: 180, draw: 260, release: 420, impact: 95 }[
        event
      ],
      duration = event === "draw" ? 0.35 : 0.12;
    oscillator.type = event === "impact" ? "triangle" : "sawtooth";
    oscillator.frequency.setValueAtTime(frequency, c.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(
      event === "draw" ? frequency * 1.7 : frequency * 0.25,
      c.currentTime + duration,
    );
    gain.gain.setValueAtTime(0.025, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(panner);
    panner.connect(this.master!);
    this.voices++;
    oscillator.onended = () => {
      this.voices--;
      oscillator.disconnect();
      gain.disconnect();
      panner.disconnect();
    };
    oscillator.start();
    oscillator.stop(c.currentTime + duration);
  }
  update(dt: number, camera: Camera, direction: Vector3): void {
    this.elapsed += dt;
    const c = this.context;
    if (!c || this.elapsed < 0.1) return;
    this.elapsed = 0;
    const l = c.listener,
      p = camera.position;
    camera.getWorldDirection(direction);
    l.positionX.value = p.x;
    l.positionY.value = p.y;
    l.positionZ.value = p.z;
    l.forwardX.value = direction.x;
    l.forwardY.value = direction.y;
    l.forwardZ.value = direction.z;
    l.upX.value = 0;
    l.upY.value = 1;
    l.upZ.value = 0;
  }
  dispose(): void {
    this.abort.abort();
    void this.context?.close().catch(() => {});
    this.context = null;
  }
}
