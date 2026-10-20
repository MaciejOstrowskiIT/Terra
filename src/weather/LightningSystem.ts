import * as THREE from "three/webgpu";
import { hashSeed } from "../utils/SeededRandom";
import type { WeatherSimulation } from "./WeatherSimulation";
export class LightningSystem {
  flash = 0;
  private cursor = 0;
  private key = "";
  private last = -100;
  private frameTime = 0;
  private remaining = 0;
  private pending: { at: number; distance: number }[] = [];
  private light = new THREE.PointLight("#d4e6ff", 0, 700, 1.3);
  private geometry = new THREE.BufferGeometry();
  private material = new THREE.LineBasicNodeMaterial({
    color: "#e7eeff",
    transparent: true,
    depthTest: true,
  });
  private bolt: THREE.Line;
  private points = new Float32Array(12 * 3);
  onThunder: (distance: number) => void = () => {};
  constructor(scene: THREE.Scene) {
    this.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.points, 3),
    );
    this.bolt = new THREE.Line(this.geometry, this.material);
    this.bolt.visible = false;
    this.bolt.frustumCulled = false;
    scene.add(this.bolt, this.light);
  }
  reset(sim: WeatherSimulation): void {
    this.cursor = sim.time;
    this.frameTime = sim.time;
    this.key = sim.key;
    this.pending = [];
    this.flash = 0;
    this.remaining = 0;
    this.last = -100;
    this.bolt.visible = false;
    this.light.intensity = 0;
  }
  update(
    sim: WeatherSimulation,
    camera: THREE.Camera,
    time: number,
    reduced: boolean,
    enabled: boolean,
    visualDt?: number,
  ): void {
    if (sim.key !== this.key || time < this.cursor) this.reset(sim);
    const start = this.cursor,
      end = time,
      size = sim.regions.size,
      cx = Math.floor(camera.position.x / size),
      cz = Math.floor(camera.position.z / size);
    this.remaining = Math.max(
      0,
      this.remaining - (visualDt ?? Math.max(0, time - this.frameTime)),
    );
    this.frameTime = time;
    if (end - start >= 0.2 && end - start < 60)
      for (let z = cz - 1; z <= cz + 1; z++)
        for (let x = cx - 1; x <= cx + 1; x++)
          for (
            let slot = Math.floor(start / 30);
            slot <= Math.floor(end / 30);
            slot++
          ) {
            const event = sim.event(x, z, slot);
            if (
              event &&
              event.time > start &&
              event.time <= end &&
              event.time - this.last > 8
            ) {
              this.strike(
                event.x,
                event.z,
                event.time,
                event.id,
                camera,
                reduced,
                enabled,
              );
              this.remaining = Math.max(0, this.remaining - (end - event.time));
            }
          }
    if (end - start >= 0.2) this.cursor = end;
    this.flash = enabled && !reduced ? this.remaining / 0.22 : 0;
    this.light.intensity = this.flash * 25;
    this.bolt.visible = this.flash > 0;
    this.material.opacity = this.flash;
    for (let i = this.pending.length - 1; i >= 0; i--)
      if (this.pending[i].at <= time) {
        this.onThunder(this.pending[i].distance);
        this.pending.splice(i, 1);
      }
  }
  trigger(
    sim: WeatherSimulation,
    camera: THREE.Camera,
    reduced: boolean,
    enabled: boolean,
    time = sim.time,
  ): void {
    if (time - this.last < 8) return;
    this.strike(
      camera.position.x + 220,
      camera.position.z - 280,
      time,
      `${sim.key}:manual:${Math.floor(sim.time)}`,
      camera,
      reduced,
      enabled,
    );
  }
  private strike(
    x: number,
    z: number,
    time: number,
    id: string,
    camera: THREE.Camera,
    reduced: boolean,
    enabled: boolean,
  ): void {
    this.last = time;
    const distance = Math.hypot(x - camera.position.x, z - camera.position.z);
    if (this.pending.length < 4)
      this.pending.push({ at: time + distance / 343, distance });
    this.remaining = enabled && !reduced ? 0.22 : 0;
    for (let i = 0; i < 12; i++) {
      const t = i / 11,
        j = i * 3,
        h = hashSeed(`${id}:${i}`);
      this.points[j] = x + (i === 0 || i === 11 ? 0 : ((h % 100) - 50) * 0.35);
      this.points[j + 1] = camera.position.y + 280 * (1 - t);
      this.points[j + 2] = z + (((h >>> 10) % 100) - 50) * 0.25;
    }
    this.geometry.getAttribute("position").needsUpdate = true;
    this.light.position.set(x, camera.position.y + 80, z);
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ): Promise<void> {
    this.bolt.visible = true;
    try {
      await renderer.compileAsync(this.bolt, camera, scene);
    } finally {
      this.bolt.visible = false;
    }
  }
  dispose(): void {
    this.light.removeFromParent();
    this.bolt.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
