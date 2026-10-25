import RAPIER from "@dimforge/rapier3d-compat";
import { groups, Layers } from "../physics/PhysicsWorld";
import { seededRandom } from "../utils/SeededRandom";
import type { AnimalAudio } from "../wildlife/AnimalAudio";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import type { BiomeSample } from "../world/WorldGenerator";
import type { PlayerController } from "./PlayerController";

export type FootstepSurface =
  "grass" | "sand" | "stone" | "snow" | "wood" | "water";
export function footstepSurface(
  biome: BiomeSample,
  underground: boolean,
  wood: boolean,
  wading: boolean,
): FootstepSurface {
  if (wading) return "water";
  if (wood) return "wood";
  if (underground) return "stone";
  if (biome.snow > 0.4 || biome.name === "Snowy mountains") return "snow";
  if (["Desert", "Beaches", "Ocean"].includes(biome.name)) return "sand";
  if (biome.name === "Mountains") return "stone";
  return "grass";
}

/** Distance-based cadence: stops at walls, ignores correction/teleport jumps and never catches up in bursts. */
export class FootstepCadence {
  private x = NaN;
  private z = NaN;
  private distance = 0;
  private cooldown = 0;
  update(
    dt: number,
    x: number,
    z: number,
    moving: boolean,
    crouching: boolean,
    sprinting: boolean,
  ): boolean {
    const travel = Math.hypot(x - this.x, z - this.z);
    this.x = x;
    this.z = z;
    this.cooldown = Math.max(0, this.cooldown - Math.max(0, dt));
    if (!moving || !Number.isFinite(travel) || travel > 3 || dt > 0.25) {
      this.distance = 0;
      return false;
    }
    this.distance += travel;
    const stride = crouching ? 1 : sprinting ? 1.9 : 1.5;
    if (this.distance < stride || this.cooldown > 0) return false;
    this.distance %= stride;
    this.cooldown = 0.18;
    return true;
  }
}

const timbres: Record<
  FootstepSurface,
  { frequency: number; duration: number; noise: number }
> = {
  grass: { frequency: 850, duration: 0.22, noise: 0.085 },
  sand: { frequency: 650, duration: 0.27, noise: 0.10 },
  stone: { frequency: 1200, duration: 0.16, noise: 0.075 },
  snow: { frequency: 1100, duration: 0.28, noise: 0.095 },
  wood: { frequency: 380, duration: 0.19, noise: 0.09 },
  water: { frequency: 900, duration: 0.28, noise: 0.12 },
};

/** Local player presentation, shared by offline play and network prediction. No network rewards or simulation changes. */
export class FootstepAudio {
  private cadence = new FootstepCadence();
  private context: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private voices = new Map<AudioBufferSourceNode, AudioNode[]>();
  private random = seededRandom("terra-footsteps-v1");
  constructor(
    private audio: AnimalAudio,
    private generator: () => TerrainGenerator,
  ) {}
  update(dt: number, player: PlayerController, active: boolean): void {
    const walking =
      active &&
      !document.hidden &&
      player.enabled &&
      player.grounded &&
      !player.ladder.active &&
      !player.swimming.active &&
      player.horizontalSpeed > 0.2;
    if (
      !this.cadence.update(
        dt,
        player.position.x,
        player.position.z,
        walking,
        player.crouching,
        player.sprinting,
      )
    )
      return;
    const c = this.audio.audioContext;
    if (
      !c ||
      c.state !== "running" ||
      !this.audio.output ||
      this.voices.size >= 4
    )
      return;
    const feet = player.position.y - player.height / 2;
    // One bounded ray per audible step, including building floors and cave colliders.
    const hit = player.physics.world.castRayAndGetNormal(
      new RAPIER.Ray(
        { x: player.position.x, y: feet + 0.3, z: player.position.z },
        { x: 0, y: -1, z: 0 },
      ),
      0.9,
      true,
      undefined,
      groups(Layers.player, Layers.terrain | Layers.building | Layers.obstacle),
      player.collider,
    );
    if (!hit || hit.normal.y < 0.3) return;
    const generator = this.generator(),
      { x, z } = player.position;
    const terrainHeight = generator.height(x, z);
    const biome = generator.biomes.sample(x, z, terrainHeight, 0);
    const wood =
      ((hit.collider.collisionGroups() >>> 16) & Layers.building) !== 0;
    const surface = footstepSurface(
      biome,
      feet < terrainHeight - 3,
      wood,
      player.swimming.wading,
    );
    if (!this.context) {
      this.context = c;
      this.buffer = c.createBuffer(
        1,
        Math.ceil(c.sampleRate * 0.4),
        c.sampleRate,
      );
      const data = this.buffer.getChannelData(0),
        noise = seededRandom("terra-step-noise-v1");
      // Blend softened noise with a little texture; no pitched impact or ringing.
      let softened = 0;
      for (let i = 0; i < data.length; i++) {
        const white = noise() * 2 - 1;
        softened += (white - softened) * 0.18;
        data[i] = softened * 0.8 + white * 0.2;
      }
    }
    const sound = timbres[surface],
      source = c.createBufferSource(),
      filter = c.createBiquadFilter();
    const gain = c.createGain();
    const strength = player.crouching ? 0.35 : player.sprinting ? 1.15 : 0.8;
    const variation = 0.92 + this.random() * 0.16;
    source.buffer = this.buffer;
    source.playbackRate.value = variation;
    filter.type = "lowpass";
    filter.frequency.value = sound.frequency * variation;
    filter.Q.value = 0.45;
    gain.gain.setValueAtTime(0, c.currentTime);
    gain.gain.linearRampToValueAtTime(
      sound.noise * strength,
      c.currentTime + 0.025,
    );
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      c.currentTime + sound.duration,
    );
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.audio.output);
    const nodes = [filter, gain];
    this.voices.set(source, nodes);
    source.onended = () => {
      source.disconnect();
      for (const node of nodes) node.disconnect();
      this.voices.delete(source);
    };
    source.start();
    source.stop(c.currentTime + sound.duration + 0.02);
  }
  dispose(): void {
    for (const [source, nodes] of this.voices) {
      source.onended = null;
      source.stop();
      source.disconnect();
      for (const node of nodes) node.disconnect();
    }
    this.voices.clear();
    this.buffer = null;
    this.context = null;
  }
}
