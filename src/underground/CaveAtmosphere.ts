import * as THREE from "three/webgpu";
import { hashSeed } from "../utils/SeededRandom";
import type { AnimalAudio } from "../wildlife/AnimalAudio";
/** Small pooled dust/drip particles and an asset-free filtered cave bed with a short echo. */
export class CaveAtmosphere {
  enabled = true;
  private geometry = new THREE.SphereGeometry(0.018, 3, 2);
  private material = new THREE.MeshBasicNodeMaterial({
    color: "#b2c4c7",
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  private mesh = new THREE.InstancedMesh(this.geometry, this.material, 1024);
  private dummy = new THREE.Object3D();
  private context: AudioContext | null = null;
  private source?: AudioBufferSourceNode;
  private gain?: GainNode;
  private filter?: BiquadFilterNode;
  private delay?: DelayNode;
  private echo?: GainNode;
  private dripSlot = -1;
  private drip?: OscillatorNode;
  constructor(
    scene: THREE.Scene,
    private audio: AnimalAudio,
  ) {
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  update(
    camera: THREE.Camera,
    time: number,
    inside: boolean,
    active: boolean,
  ): void {
    this.mesh.count = this.enabled && inside ? 64 : 0;
    for (let i = 0; i < this.mesh.count; i++) {
      const h = hashSeed(`cave-dust:${i}`),
        drip = i % 7 === 0;
      this.dummy.position.set(
        camera.position.x +
          (((h % 1000) / 1000) * 16 - 8) +
          Math.sin(time * 0.08 + i) * 0.4,
        camera.position.y +
          3 -
          (((time * (drip ? 2.5 : 0.09) + ((h >>> 10) % 100)) / 7) % 6),
        camera.position.z + (((h >>> 20) % 1000) / 1000) * 16 - 8,
      );
      this.dummy.scale.set(0.7, drip ? 4 : 0.7, 0.7);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (this.mesh.count) this.mesh.instanceMatrix.needsUpdate = true;
    const c = this.audio.audioContext;
    if (c && !this.context) {
      this.context = c;
      const buffer = c.createBuffer(1, c.sampleRate, c.sampleRate),
        data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++)
        data[i] = ((hashSeed(`cave-audio:${i}`) / 4294967296) * 2 - 1) * 0.6;
      this.source = c.createBufferSource();
      this.source.buffer = buffer;
      this.source.loop = true;
      this.filter = c.createBiquadFilter();
      this.filter.type = "lowpass";
      this.filter.frequency.value = 180;
      this.gain = c.createGain();
      this.gain.gain.value = 0;
      this.delay = c.createDelay(0.5);
      this.delay.delayTime.value = 0.17;
      this.echo = c.createGain();
      this.echo.gain.value = 0.18;
      this.source.connect(this.filter);
      this.filter.connect(this.gain);
      this.gain.connect(this.audio.output!);
      this.gain.connect(this.delay);
      this.delay.connect(this.echo);
      this.echo.connect(this.audio.output!);
      this.source.start();
    }
    if (this.context && this.gain)
      this.gain.gain.setTargetAtTime(
        inside && active && this.enabled ? 0.055 : 0,
        this.context.currentTime,
        0.8,
      );
    const slot = Math.floor(time / 3);
    if (
      this.context &&
      inside &&
      active &&
      this.enabled &&
      slot !== this.dripSlot
    ) {
      this.dripSlot = slot;
      const c = this.context,
        h = hashSeed(`cave-drip:${slot}`),
        voice = (this.drip = c.createOscillator()),
        gain = c.createGain(),
        panner = c.createPanner();
      panner.panningModel = "HRTF";
      panner.refDistance = 2;
      panner.positionX.value = camera.position.x + (h % 11) - 5;
      panner.positionY.value = camera.position.y + 2;
      panner.positionZ.value = camera.position.z + ((h >>> 8) % 11) - 5;
      voice.frequency.setValueAtTime(1100, c.currentTime);
      voice.frequency.exponentialRampToValueAtTime(380, c.currentTime + 0.13);
      gain.gain.setValueAtTime(0.018, c.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.16);
      voice.connect(gain);
      gain.connect(panner);
      panner.connect(this.audio.output!);
      if (this.delay) panner.connect(this.delay);
      voice.onended = () => {
        voice.disconnect();
        gain.disconnect();
        panner.disconnect();
        if (this.drip === voice) this.drip = undefined;
      };
      voice.start();
      voice.stop(c.currentTime + 0.18);
    }
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.source?.stop();
    this.drip?.stop();
    for (const n of [
      this.source,
      this.filter,
      this.gain,
      this.delay,
      this.echo,
    ])
      n?.disconnect();
    this.context = null;
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ): Promise<void> {
    this.mesh.count = 1;
    try {
      await renderer.compileAsync(this.mesh, camera, scene);
    } finally {
      this.mesh.count = 0;
    }
  }
}
