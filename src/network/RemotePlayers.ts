import * as THREE from "three/webgpu";
import { InterpolationBuffer } from "./Interpolation";
import type { NetworkWorld } from "./State";
export class RemotePlayers {
  private avatars = new Map<
    string,
    {
      root: THREE.Group;
      limbs: THREE.Mesh[];
      buffer: InterpolationBuffer;
      hand: THREE.Mesh;
      equipment: string;
    }
  >();
  private geometry = new THREE.BoxGeometry(1, 1, 1);
  private skin = new THREE.MeshStandardMaterial({
    color: "#cba77c",
    roughness: 1,
  });
  private cloth = new THREE.MeshStandardMaterial({
    color: "#516e58",
    roughness: 1,
  });
  private leather = new THREE.MeshStandardMaterial({
    color: "#493a2c",
    roughness: 1,
  });
  constructor(
    private scene: THREE.Scene,
    private selfId: string,
    private tickRate = 30,
    private interpolationMs = 120,
  ) {}
  snapshot(state: NetworkWorld): void {
    const visible = new Set<string>();
    for (const [id, p] of state.players) {
      if (id === this.selfId) continue;
      visible.add(id);
      let avatar = this.avatars.get(id);
      if (!avatar) {
        const root = new THREE.Group(),
          limbs: THREE.Mesh[] = [];
        const part = (
          material: THREE.Material,
          x: number,
          y: number,
          z: number,
          w: number,
          h: number,
          d: number,
        ) => {
          const m = new THREE.Mesh(this.geometry, material);
          m.position.set(x, y, z);
          m.scale.set(w, h, d);
          root.add(m);
          return m;
        };
        part(this.skin, 0, 1.56, 0, 0.34, 0.34, 0.34);
        part(this.cloth, 0, 1.05, 0, 0.48, 0.65, 0.25);
        limbs.push(
          part(this.cloth, -0.34, 1.02, 0, 0.17, 0.6, 0.2),
          part(this.cloth, 0.34, 1.02, 0, 0.17, 0.6, 0.2),
          part(this.leather, -0.14, 0.36, 0, 0.2, 0.72, 0.23),
          part(this.leather, 0.14, 0.36, 0, 0.2, 0.72, 0.23),
        );
        const hand = part(this.leather, 0.38, 0.9, -0.35, 0.08, 0.6, 0.08);
        hand.rotation.x = Math.PI / 3;
        avatar = {
          root,
          limbs,
          buffer: new InterpolationBuffer(
            this.interpolationMs,
            this.tickRate,
            80,
            6,
          ),
          hand,
          equipment: "",
        };
        this.scene.add(root);
        this.avatars.set(id, avatar);
      }
      avatar.buffer.push(
        { ...p.toJSON(), name: p.name } as import("./Protocol").Pose,
        performance.now(),
      );
    }
    for (const [id, a] of this.avatars)
      if (!visible.has(id)) {
        this.scene.remove(a.root);
        this.avatars.delete(id);
      }
  }
  update(now: number): void {
    for (const a of this.avatars.values()) {
      const p = a.buffer.sample(now);
      if (!p) continue;
      a.root.position.set(
        p.x,
        p.y - (p.state === "Crouching" ? 0.55 : 0.9),
        p.z,
      );
      a.root.rotation.set(p.health <= 0 ? Math.PI / 2 : 0, p.yaw, 0);
      a.root.scale.y +=
        ((p.state === "Crouching" ? 0.65 : 1) - a.root.scale.y) * 0.25;
      const active = [
          "Walking",
          "Sprinting",
          "Swimming",
          "Diving",
          "Wading",
          "Climbing",
        ].includes(p.state),
        swim = ["Swimming", "Diving"].includes(p.state),
        rate = p.state === "Sprinting" ? 14 : 8;
      a.limbs.forEach((m, i) => {
        const target = active
          ? Math.sin((now / 1000) * rate + (i % 2) * Math.PI) *
            (0.55 + (swim ? 0.6 : 0))
          : 0;
        m.rotation.x += (target - m.rotation.x) * 0.3;
      });
      a.hand.visible = p.equipment !== "hands" && p.health > 0;
      a.hand.scale.set(p.equipment.includes("axe") ? 0.25 : 0.08, 0.6, 0.08);
    }
  }
  dispose(): void {
    this.reset();
    this.geometry.dispose();
    this.skin.dispose();
    this.cloth.dispose();
    this.leather.dispose();
  }
  get buffered(): number {
    return [...this.avatars.values()].reduce((n, a) => n + a.buffer.size, 0);
  }
  get corrections(): number {
    return [...this.avatars.values()].reduce(
      (n, a) => n + a.buffer.corrections,
      0,
    );
  }
  reset(): void {
    for (const a of this.avatars.values()) this.scene.remove(a.root);
    this.avatars.clear();
  }
}
