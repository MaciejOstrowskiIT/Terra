import type GUI from "lil-gui";
import { seededRandom } from "../utils/SeededRandom";
import type { AnimalAudio } from "../wildlife/AnimalAudio";

export interface AmbientEnvironment {
  forest: number;
  water: number;
  hour: number;
  rain: number;
  wind: number;
  indoor: boolean;
  active: boolean;
}

/** Presentation only: never affects world generation or simulation. */
export function ambientMix(e: AmbientEnvironment) {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const day = clamp((Math.sin(((e.hour - 6) / 24) * Math.PI * 2) + 0.15) * 3);
  const exposure = e.active ? (e.indoor ? 0.16 : 1) : 0;
  const calm = 1 - clamp(e.rain) * 0.9;
  return {
    leaves: clamp(e.forest) * (0.008 + clamp(e.wind / 18) * 0.024) * exposure,
    water: clamp(e.water) * 0.045 * exposure,
    birds: clamp(e.forest) * day * calm * exposure,
    insects: clamp(e.forest) * (1 - day) * calm * exposure,
  };
}

const preferenceKey = "terra-ambient-audio-v1";
type Preview = "Automatic" | "Forest day" | "Forest night" | "Shore";

/** A bounded, asset-free ambient prototype using the gesture-unlocked game bus. */
export class AmbientAudioSystem {
  readonly settings = { enabled: true, volume: 0.65 };
  private preview: Preview = "Automatic";
  private previewUntil = 0;
  private context: AudioContext | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private gains: GainNode[] = [];
  private filters: BiquadFilterNode[] = [];
  private voices = new Map<OscillatorNode, AudioNode[]>();
  private random = seededRandom("terra-ambient-poc-v1");
  private nextCall = 0;
  private nextUpdate = 0;
  private abort = new AbortController();
  constructor(private audio: AnimalAudio) {
    try {
      const saved: unknown = JSON.parse(
        localStorage.getItem(preferenceKey) ?? "null",
      );
      if (saved && typeof saved === "object") {
        if ("enabled" in saved && typeof saved.enabled === "boolean")
          this.settings.enabled = saved.enabled;
        if (
          "volume" in saved &&
          typeof saved.volume === "number" &&
          Number.isFinite(saved.volume)
        )
          this.settings.volume = Math.max(0, Math.min(1, saved.volume));
      }
    } catch {
      /* Browser storage is optional. */
    }
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) this.silence();
      },
      { signal: this.abort.signal },
    );
  }
  controls(gui: GUI): void {
    const folder = gui.addFolder("Ambient audio (PoC)");
    const save = () => {
      try {
        localStorage.setItem(preferenceKey, JSON.stringify(this.settings));
      } catch {}
    };
    folder.add(this.settings, "enabled").name("Enable ambience").onChange(save);
    folder
      .add(this.settings, "volume", 0, 1, 0.05)
      .name("Ambience volume")
      .onChange(save);
    const test = { scene: "Forest day" as Exclude<Preview, "Automatic"> };
    folder
      .add(test, "scene", ["Forest day", "Forest night", "Shore"])
      .name("Preview scene");
    folder
      .add(
        {
          play: () => {
            this.preview = test.scene;
            this.previewUntil = performance.now() + 12000;
            this.nextCall = 0;
            this.nextUpdate = 0;
          },
        },
        "play",
      )
      .name("Preview for 12 seconds");
    folder
      .add(
        {
          stop: () => {
            this.preview = "Automatic";
            this.nextUpdate = 0;
          },
        },
        "stop",
      )
      .name("Stop preview");
    folder.close();
  }
  private initialize(): void {
    const c = this.audio.audioContext;
    if (!c || this.context || !this.audio.output) return;
    this.context = c;
    const buffer = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
    const data = buffer.getChannelData(0);
    const noise = seededRandom("terra-ambient-noise-v1");
    for (let i = 0; i < data.length; i++) data[i] = noise() * 2 - 1;
    for (let i = 0; i < 2; i++) {
      const source = c.createBufferSource(),
        filter = c.createBiquadFilter(),
        gain = c.createGain();
      source.buffer = buffer;
      source.loop = true;
      filter.type = "lowpass";
      filter.frequency.value = i === 0 ? 1800 : 800;
      filter.Q.value = 0.5;
      gain.gain.value = 0;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.audio.output);
      source.start(0, i * 1.3);
      this.sources.push(source);
      this.filters.push(filter);
      this.gains.push(gain);
    }
  }
  update(environment: AmbientEnvironment): void {
    this.initialize();
    const c = this.context;
    if (!c || c.state !== "running" || c.currentTime < this.nextUpdate) return;
    this.nextUpdate = c.currentTime + 0.25;
    if (performance.now() >= this.previewUntil) this.preview = "Automatic";
    const e =
      this.preview === "Automatic"
        ? environment
        : {
            ...environment,
            forest: this.preview === "Shore" ? 0 : 1,
            water: this.preview === "Shore" ? 1 : 0,
            hour: this.preview === "Forest night" ? 0 : 12,
            rain: 0,
            indoor: false,
          };
    // Preview may play in settings, but never in a hidden tab.
    const active =
      !document.hidden &&
      this.settings.enabled &&
      (environment.active || this.preview !== "Automatic");
    const mix = ambientMix({ ...e, active });
    const volume = this.settings.volume;
    this.gains[0].gain.setTargetAtTime(
      mix.leaves * volume * (0.8 + Math.sin(c.currentTime * 0.37) * 0.2),
      c.currentTime,
      1,
    );
    this.gains[1].gain.setTargetAtTime(
      mix.water * volume * (0.75 + Math.sin(c.currentTime * 0.65) * 0.25),
      c.currentTime,
      1.2,
    );
    if (!active) {
      this.silence();
      return;
    }
    if (c.currentTime < this.nextCall) return;
    this.nextCall = c.currentTime + 2.5 + this.random() * 5;
    const night = mix.insects > mix.birds;
    const strength = night ? mix.insects : mix.birds;
    if (strength < 0.03 || this.voices.size >= 2 || !this.audio.output) return;
    const voice = c.createOscillator(),
      gain = c.createGain(),
      pan = c.createStereoPanner();
    voice.type = "sine";
    const base = night ? 4200 : 1700 + this.random() * 1400;
    const duration = night ? 0.65 : 0.9;
    for (let i = 0; i < 3; i++) {
      const t = c.currentTime + i * 0.22;
      voice.frequency.setValueAtTime(base, t);
      voice.frequency.exponentialRampToValueAtTime(
        base * (night ? 1.03 : 1.45),
        t + 0.1,
      );
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(
        strength * volume * (night ? 0.012 : 0.025),
        t + 0.02,
      );
      gain.gain.linearRampToValueAtTime(0, t + 0.18);
    }
    pan.pan.value = this.random() * 1.6 - 0.8;
    voice.connect(gain);
    gain.connect(pan);
    pan.connect(this.audio.output);
    this.voices.set(voice, [gain, pan]);
    voice.onended = () => {
      voice.disconnect();
      gain.disconnect();
      pan.disconnect();
      this.voices.delete(voice);
    };
    voice.start();
    voice.stop(c.currentTime + duration);
  }
  private silence(): void {
    const c = this.context;
    if (!c) return;
    for (const gain of this.gains)
      gain.gain.setTargetAtTime(0, c.currentTime, 0.15);
    for (const [voice, nodes] of this.voices) {
      // Cancel queued chirp envelopes before fading out.
      const gain = nodes[0] as GainNode;
      gain.gain.cancelScheduledValues(c.currentTime);
      gain.gain.setTargetAtTime(0, c.currentTime, 0.03);
      voice.stop(c.currentTime + 0.15);
    }
  }
  dispose(): void {
    this.abort.abort();
    for (const source of this.sources) {
      source.stop();
      source.disconnect();
    }
    for (const [voice, nodes] of this.voices) {
      voice.onended = null;
      voice.stop();
      voice.disconnect();
      for (const node of nodes) node.disconnect();
    }
    for (const node of [...this.filters, ...this.gains]) node.disconnect();
    this.voices.clear();
    this.sources = [];
    this.filters = [];
    this.gains = [];
    this.context = null;
  }
}
