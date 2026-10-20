import type { AnimalAudio } from "../wildlife/AnimalAudio";
import type { WeatherSample } from "./WeatherState";
import { seededRandom } from "../utils/SeededRandom";
/** Asset-free seeded noise beds share the existing gesture-unlocked game audio context. */
export class WeatherAudioSystem {
  private context: AudioContext | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private gains: GainNode[] = [];
  private filters: BiquadFilterNode[] = [];
  private buffer: AudioBuffer | null = null;
  private thunderSources = new Set<AudioBufferSourceNode>();
  constructor(private audio: AnimalAudio) {}
  private initialize(): void {
    const c = this.audio.audioContext;
    if (!c || c === this.context) return;
    this.context = c;
    const buffer = (this.buffer = c.createBuffer(
        1,
        c.sampleRate * 2,
        c.sampleRate,
      )),
      values = buffer.getChannelData(0),
      random = seededRandom("terra-weather-audio1");
    for (let i = 0; i < values.length; i++) values[i] = random() * 2 - 1;
    for (let i = 0; i < 3; i++) {
      const source = c.createBufferSource(),
        filter = c.createBiquadFilter(),
        gain = c.createGain();
      source.buffer = buffer;
      source.loop = true;
      filter.type = i === 0 ? "highpass" : i === 1 ? "lowpass" : "bandpass";
      filter.frequency.value = i === 0 ? 1300 : i === 1 ? 220 : 2400;
      filter.Q.value = i === 2 ? 7 : 0.7;
      gain.gain.value = 0;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.audio.output!);
      source.start();
      this.sources.push(source);
      this.filters.push(filter);
      this.gains.push(gain);
    }
  }
  update(
    s: WeatherSample,
    indoor: boolean,
    active: boolean,
    forest: boolean,
  ): void {
    this.initialize();
    const c = this.context;
    if (!c) return;
    const cover = indoor ? 0.1 : 1,
      level = active ? 1 : 0,
      values = [
        s.precipitation * (1 - s.snow) * 0.07 * cover,
        Math.min(0.055, s.windSpeed * 0.003) * cover,
        forest ? (1 - s.precipitation) * 0.004 * cover : 0,
      ];
    for (let i = 0; i < 3; i++)
      this.gains[i].gain.setTargetAtTime(values[i] * level, c.currentTime, 0.5);
  }
  thunder(distance: number): void {
    this.initialize();
    const c = this.context;
    if (!c || !this.buffer || this.thunderSources.size >= 2) return;
    const source = c.createBufferSource(),
      filter = c.createBiquadFilter(),
      gain = c.createGain();
    source.buffer = this.buffer;
    source.playbackRate.value = 0.65;
    filter.type = "lowpass";
    filter.frequency.value = 170;
    gain.gain.setValueAtTime(
      Math.max(0.015, 0.16 / (1 + distance / 400)),
      c.currentTime,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 2);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.audio.output!);
    this.thunderSources.add(source);
    source.onended = () => {
      this.thunderSources.delete(source);
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    source.start();
    source.stop(c.currentTime + 2.1);
  }
  dispose(): void {
    for (const source of this.sources) {
      source.stop();
      source.disconnect();
    }
    for (const s of this.thunderSources) s.stop();
    for (const g of this.gains) g.disconnect();
    for (const f of this.filters) f.disconnect();
    this.sources = [];
    this.gains = [];
    this.filters = [];
    this.buffer = null;
    this.context = null;
  }
}
