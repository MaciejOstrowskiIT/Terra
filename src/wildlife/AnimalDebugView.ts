import * as THREE from "three/webgpu";
import type { AnimalWorld } from "./AnimalWorld";
export class AnimalDebugView {
  options = {
    perception: false,
    ranges: false,
    states: false,
    targets: false,
    paths: false,
    collisions: false,
  };
  private geometry = new THREE.BufferGeometry();
  private material = new THREE.LineBasicNodeMaterial({
    vertexColors: true,
    depthTest: false,
    transparent: true,
    opacity: 0.65,
  });
  private lines = new THREE.LineSegments(this.geometry, this.material);
  private group = new THREE.Group();
  private labels = new Map<string, THREE.Sprite>();
  private labelMaterials = new Map<string, THREE.SpriteMaterial>();
  private elapsed = 1;
  constructor(scene: THREE.Scene) {
    this.lines.renderOrder = 50;
    this.lines.frustumCulled = false;
    this.group.add(this.lines);
    this.group.visible = false;
    scene.add(this.group);
  }
  update(dt: number, world: AnimalWorld): void {
    if (!Object.values(this.options).some(Boolean)) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    this.elapsed += dt;
    if (this.elapsed < 0.25) return;
    this.elapsed = 0;
    const points: number[] = [],
      colors: number[] = [],
      line = (a: number[], b: number[], color: number[]) => {
        points.push(...a, ...b);
        colors.push(...color, ...color);
      };
    for (const label of this.labels.values()) label.visible = false;
    for (const a of world.active.values()) {
      const [x, y, z] = a.position,
        d = a.ai.definition,
        p = [x, y + 0.2, z];
      if (this.options.ranges)
        for (let i = 0; i < 32; i++) {
          const aa = (i * Math.PI) / 16,
            bb = ((i + 1) * Math.PI) / 16;
          line(
            [
              x + Math.sin(aa) * d.detection,
              y + 0.15,
              z + Math.cos(aa) * d.detection,
            ],
            [
              x + Math.sin(bb) * d.detection,
              y + 0.15,
              z + Math.cos(bb) * d.detection,
            ],
            [0.5, 0.8, 0.5],
          );
        }
      if (this.options.perception) {
        for (const side of [-1, 1]) {
          const angle = a.ai.yaw + (side * d.fov * Math.PI) / 360;
          line(
            p,
            [
              x + Math.sin(angle) * d.detection,
              y + 0.2,
              z + Math.cos(angle) * d.detection,
            ],
            [0.9, 0.7, 0.2],
          );
        }
        if (a.ai.lastKnown) line(p, a.ai.lastKnown, [1, 0.4, 0.3]);
      }
      if (this.options.targets && a.ai.destination)
        line(p, a.ai.destination, [0.3, 0.7, 1]);
      if (this.options.paths) {
        let from = p;
        for (const waypoint of a.navigation.path) {
          const to = [waypoint[0], waypoint[1] + 0.15, waypoint[2]];
          line(from, to, [0.9, 0.4, 1]);
          from = to;
        }
      }
      if (this.options.collisions) {
        const r = d.radius,
          h = d.height;
        for (const sy of [0, h])
          for (let i = 0; i < 12; i++) {
            const aa = (i * Math.PI) / 6,
              bb = ((i + 1) * Math.PI) / 6;
            line(
              [x + Math.sin(aa) * r, y + sy, z + Math.cos(aa) * r],
              [x + Math.sin(bb) * r, y + sy, z + Math.cos(bb) * r],
              [0.3, 1, 0.9],
            );
          }
        for (const side of [-1, 1])
          line([x + side * r, y, z], [x + side * r, y + h, z], [0.3, 1, 0.9]);
      }
      if (this.options.states) {
        const text = `${d.name} · ${a.ai.state}`;
        let material = this.labelMaterials.get(text);
        if (!material) {
          const canvas = document.createElement("canvas");
          canvas.width = 384;
          canvas.height = 64;
          const c = canvas.getContext("2d")!;
          c.fillStyle = "#172b22dd";
          c.fillRect(0, 0, 384, 64);
          c.font = "28px sans-serif";
          c.textAlign = "center";
          c.fillStyle = "#e5ebce";
          c.fillText(text, 192, 43);
          const texture = new THREE.CanvasTexture(canvas);
          material = new THREE.SpriteMaterial({
            map: texture,
            depthTest: false,
          });
          this.labelMaterials.set(text, material);
        }
        let sprite = this.labels.get(a.id);
        if (!sprite) {
          sprite = new THREE.Sprite(material);
          sprite.scale.set(3, 0.5, 1);
          this.labels.set(a.id, sprite);
          this.group.add(sprite);
        }
        sprite.material = material;
        sprite.visible = true;
        sprite.position.set(x, y + d.height + 0.75, z);
      }
    }
    for (const [id, label] of this.labels)
      if (!world.active.has(id)) {
        label.removeFromParent();
        this.labels.delete(id);
      }
    this.geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(points, 3),
    );
    this.geometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(colors, 3),
    );
    this.geometry.setDrawRange(0, points.length / 3);
  }
  dispose(): void {
    this.group.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    for (const m of this.labelMaterials.values()) {
      m.map?.dispose();
      m.dispose();
    }
    this.labels.clear();
  }
}
