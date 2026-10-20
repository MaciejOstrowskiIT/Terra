import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { animalRegistry, type Species } from "./AnimalRegistry";
import type { AnimalAIController } from "./AnimalAIController";
import type { Vec3 } from "../building/BuildingRegistry";
export interface AnimalVisual {
  ai: AnimalAIController;
  position: Vec3;
  previous: Vec3;
  deathAge: number;
  phase: number;
  display: THREE.Vector3;
  displayYaw: number;
}
interface Model {
  body: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  pivot: Vec3;
  legs: Vec3[];
}
interface Batch {
  model: Model;
  body: THREE.InstancedMesh;
  head: THREE.InstancedMesh;
  legs: THREE.InstancedMesh;
}
function modelFor(species: Species): Model {
  const body: THREE.BufferGeometry[] = [],
    head: THREE.BufferGeometry[] = [];
  let target = body;
  const add = (
    geometry: THREE.BufferGeometry,
    position: Vec3,
    scale: Vec3,
    tint: string,
    angles: Vec3 = [0, 0, 0],
  ) => {
    if (geometry.index) {
      const unindexed = geometry.toNonIndexed();
      geometry.dispose();
      geometry = unindexed;
    }
    const pose = new THREE.Matrix4().compose(
      new THREE.Vector3(...position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...angles)),
      new THREE.Vector3(...scale),
    );
    geometry.applyMatrix4(pose);
    const color = new THREE.Color(tint),
      values = new Float32Array(geometry.getAttribute("position").count * 3);
    for (let i = 0; i < values.length; i += 3) {
      values[i] = color.r;
      values[i + 1] = color.g;
      values[i + 2] = color.b;
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(values, 3));
    target.push(geometry);
  };
  const ellipsoid = (p: Vec3, s: Vec3, color: string) =>
    add(new THREE.IcosahedronGeometry(1, 1), p, s, color);
  const cone = (p: Vec3, s: Vec3, color: string, angles: Vec3 = [0, 0, 0]) =>
    add(new THREE.ConeGeometry(1, 1, 5), p, s, color, angles);
  const branch = (from: Vec3, to: Vec3, r: number, color: string) => {
    const a = new THREE.Vector3(...from),
      b = new THREE.Vector3(...to),
      direction = b.clone().sub(a),
      g = new THREE.CylinderGeometry(r * 0.65, r, direction.length(), 5);
    g.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        direction.normalize(),
      ),
    );
    add(g, a.add(b).multiplyScalar(0.5).toArray() as Vec3, [1, 1, 1], color);
  };
  let pivot: Vec3,
    legHeight: number,
    legRadius: number,
    legs: Vec3[],
    fur: string;
  if (species === "deer") {
    fur = "#98734c";
    ellipsoid([0, 1.18, 0], [0.32, 0.44, 0.78], fur);
    ellipsoid([0, 1.13, 0.5], [0.24, 0.32, 0.3], "#d5bf90");
    ellipsoid([0, 1.1, 0.86], [0.12, 0.12, 0.2], "#e2d2aa");
    pivot = [0, 1.72, -0.7];
    target = head;
    ellipsoid([0, 0.16, -0.09], [0.18, 0.28, 0.3], fur);
    ellipsoid([0, 0.02, -0.38], [0.14, 0.12, 0.24], "#b39469");
    ellipsoid([0, 0.02, -0.59], [0.12, 0.085, 0.07], "#34362e");
    for (const side of [-1, 1]) {
      ellipsoid([side * 0.23, 0.34, 0.01], [0.18, 0.08, 0.12], fur);
      branch([side * 0.1, 0.35, 0], [side * 0.2, 0.93, 0.06], 0.028, "#d0ba8b");
      branch(
        [side * 0.17, 0.65, 0.03],
        [side * 0.42, 0.84, 0.02],
        0.023,
        "#d0ba8b",
      );
      branch(
        [side * 0.2, 0.85, 0.04],
        [side * 0.35, 1.04, 0.14],
        0.018,
        "#d0ba8b",
      );
      ellipsoid([side * 0.16, 0.19, -0.24], [0.027, 0.03, 0.035], "#151d18");
    }
    legHeight = 0.86;
    legRadius = 0.065;
    legs = [
      [-0.23, 0.82, -0.48],
      [0.23, 0.82, -0.48],
      [-0.23, 0.82, 0.5],
      [0.23, 0.82, 0.5],
    ];
  } else if (species === "boar") {
    fur = "#655247";
    ellipsoid([0, 0.59, 0.03], [0.46, 0.44, 0.75], fur);
    ellipsoid([0, 0.79, -0.2], [0.36, 0.25, 0.55], "#4c443d");
    for (let i = 0; i < 5; i++)
      cone([0, 1.03, -0.4 + i * 0.16], [0.07, 0.2, 0.1], "#3e3d33");
    pivot = [0, 0.58, -0.58];
    target = head;
    ellipsoid([0, 0.04, -0.12], [0.32, 0.31, 0.4], fur);
    ellipsoid([0, -0.03, -0.45], [0.24, 0.16, 0.19], "#a7826a");
    for (const side of [-1, 1]) {
      cone([side * 0.23, 0.34, 0.03], [0.16, 0.25, 0.12], fur, [
        0,
        0,
        -side * 0.5,
      ]);
      ellipsoid([side * 0.23, 0.12, -0.29], [0.035, 0.04, 0.035], "#161c17");
      cone([side * 0.22, -0.02, -0.44], [0.055, 0.3, 0.055], "#e4d5b2", [
        0.25,
        0,
        -side * 0.6,
      ]);
      ellipsoid([side * 0.1, -0.02, -0.61], [0.035, 0.025, 0.02], "#493e35");
    }
    legHeight = 0.35;
    legRadius = 0.09;
    legs = [
      [-0.3, 0.35, -0.4],
      [0.3, 0.35, -0.4],
      [-0.3, 0.35, 0.43],
      [0.3, 0.35, 0.43],
    ];
  } else if (species === "wolf") {
    fur = "#7f8580";
    ellipsoid([0, 0.85, 0], [0.29, 0.35, 0.71], fur);
    ellipsoid([0, 1.02, -0.42], [0.35, 0.39, 0.34], "#969b8b");
    branch([0, 0.87, 0.52], [0, 0.63, 1.14], 0.16, "#5e6863");
    pivot = [0, 1, -0.64];
    target = head;
    ellipsoid([0, 0.13, -0.06], [0.22, 0.28, 0.29], fur);
    ellipsoid([0, 0.01, -0.37], [0.14, 0.12, 0.29], "#b7b9a7");
    ellipsoid([0, 0.04, -0.62], [0.11, 0.08, 0.07], "#202a25");
    for (const side of [-1, 1]) {
      cone([side * 0.15, 0.43, 0.04], [0.13, 0.34, 0.13], "#5f6b64");
      cone([side * 0.15, 0.43, -0.02], [0.075, 0.2, 0.07], "#b3a99a");
      ellipsoid([side * 0.18, 0.2, -0.26], [0.035, 0.03, 0.03], "#e3c36c");
    }
    legHeight = 0.64;
    legRadius = 0.06;
    legs = [
      [-0.19, 0.62, -0.43],
      [0.19, 0.62, -0.43],
      [-0.19, 0.62, 0.43],
      [0.19, 0.62, 0.43],
    ];
  } else {
    fur = "#aaa18c";
    ellipsoid([0, 0.29, 0.06], [0.21, 0.26, 0.35], fur);
    ellipsoid([0, 0.24, 0.39], [0.13, 0.13, 0.13], "#e0ddd0");
    pivot = [0, 0.4, -0.22];
    target = head;
    ellipsoid([0, 0.05, -0.06], [0.17, 0.18, 0.2], fur);
    ellipsoid([0, -0.025, -0.25], [0.07, 0.04, 0.045], "#c48b84");
    for (const side of [-1, 1]) {
      ellipsoid([side * 0.08, 0.34, 0.01], [0.065, 0.3, 0.075], fur);
      ellipsoid([side * 0.08, 0.35, -0.045], [0.032, 0.22, 0.024], "#c2a596");
      ellipsoid([side * 0.14, 0.07, -0.14], [0.027, 0.03, 0.03], "#171e18");
    }
    legHeight = 0.16;
    legRadius = 0.055;
    legs = [
      [-0.13, 0.16, -0.19],
      [0.13, 0.16, -0.19],
      [-0.16, 0.16, 0.17],
      [0.16, 0.16, 0.17],
    ];
  }
  if (species === "deer") {
    for (const part of head) part.translate(0, 0.42, -0.2);
    pivot = [0, 1.3, -0.5];
    target = head;
    branch([0, 0, 0], [0, 0.53, -0.28], 0.2, fur);
  }
  target = [];
  add(
    new THREE.CylinderGeometry(legRadius, legRadius * 0.8, legHeight, 5),
    [0, -legHeight / 2, 0],
    [1, 1, 1],
    fur,
  );
  ellipsoid(
    [0, -legHeight + 0.035, -0.035],
    [legRadius * 1.3, 0.05, legRadius * 1.7],
    species === "rabbit" ? "#c8c1a8" : "#3d4135",
  );
  const merge = (parts: THREE.BufferGeometry[]) => {
    const g = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    g.computeBoundingSphere();
    return g;
  };
  return {
    body: merge(body),
    head: merge(head),
    leg: merge(target),
    pivot,
    legs,
  };
}
/** Three instanced batches per species; moving head and legs need no per-animal draw calls. */
export class AnimalRenderer {
  private group = new THREE.Group();
  private batches = new Map<Species, Batch>();
  private material = new THREE.MeshStandardNodeMaterial({
    vertexColors: true,
    roughness: 1,
    flatShading: true,
  });
  private dummy = new THREE.Object3D();
  private local = new THREE.Object3D();
  private matrix = new THREE.Matrix4();
  private tint = new THREE.Color();
  private farElapsed = 1;
  constructor(scene: THREE.Scene) {
    for (const d of animalRegistry.all()) {
      const model = modelFor(d.id),
        body = new THREE.InstancedMesh(model.body, this.material, 1024),
        head = new THREE.InstancedMesh(model.head, this.material, 1024),
        legs = new THREE.InstancedMesh(model.leg, this.material, 1024);
      for (const m of [body, head, legs]) {
        m.count = 0;
        m.frustumCulled = false;
        this.group.add(m);
      }
      this.batches.set(d.id, { model, body, head, legs });
    }
    scene.add(this.group);
  }
  update(
    dt: number,
    animals: Iterable<AnimalVisual>,
    camera: THREE.Vector3,
    animate = true,
  ): void {
    this.farElapsed += dt;
    const farTick = this.farElapsed >= 0.15;
    if (farTick) this.farElapsed = 0;
    const counts = new Map<Species, number>();
    for (const a of animals) {
      const d = a.ai.definition,
        species = d.id,
        b = this.batches.get(species)!,
        index = counts.get(species) ?? 0;
      counts.set(species, index + 1);
      const near =
          Math.hypot(a.position[0] - camera.x, a.position[2] - camera.z) < 65,
        blend = 1 - Math.exp(-dt * 20);
      a.display.x += (a.position[0] - a.display.x) * blend;
      a.display.y += (a.position[1] - a.display.y) * blend;
      a.display.z += (a.position[2] - a.display.z) * blend;
      a.displayYaw +=
        Math.atan2(
          Math.sin(a.ai.yaw - a.displayYaw),
          Math.cos(a.ai.yaw - a.displayYaw),
        ) * blend;
      if (animate && (near || farTick))
        a.phase += (near ? dt : 0.15) * (a.ai.speed > 3 ? 13 : 6);
      const stride = a.ai.speed > 0 ? 0.55 : 0;
      const dead = a.ai.record.dead,
        roll = dead ? (Math.min(1, a.deathAge / 0.65) * Math.PI) / 2 : 0;
      this.dummy.position.copy(a.display);
      const modelYaw = a.displayYaw + Math.PI;
      this.dummy.rotation.set(0, modelYaw, roll);
      this.dummy.scale.setScalar(1);
      if (!dead && a.ai.speed === 0)
        this.dummy.position.y += Math.sin(a.phase) * 0.012;
      if (species === "rabbit" && !dead && a.ai.speed > 0)
        this.dummy.position.y += Math.max(0, Math.sin(a.phase)) * 0.13;
      if (dead) {
        this.dummy.position.x +=
          Math.cos(modelYaw) * Math.sin(roll) * d.height * 0.62;
        this.dummy.position.z -=
          Math.sin(modelYaw) * Math.sin(roll) * d.height * 0.62;
        this.dummy.position.y += d.radius + 0.05;
      }
      this.dummy.updateMatrix();
      this.tint.set(a.ai.hurt > 0 ? "#efaa91" : "#ffffff");
      b.body.setMatrixAt(index, this.dummy.matrix);
      b.body.setColorAt(index, this.tint);
      const attacking = a.ai.state === "Attack",
        attackTime = a.ai.machine.elapsed,
        windup = Math.min(1, attackTime / d.windup);
      const attackPitch =
        species === "boar"
          ? 0.5 * windup
          : attackTime < d.windup
            ? -0.35 * Math.sin((windup * Math.PI) / 2)
            : 0.3 * Math.max(0, 1 - (attackTime - d.windup) / 0.35);
      this.local.position.set(...b.model.pivot);
      this.local.rotation.set(
        dead
          ? -0.3
          : a.ai.state === "Graze"
            ? -1.65
            : attacking
              ? attackPitch
              : 0,
        0,
        0,
      );
      this.local.updateMatrix();
      this.matrix.multiplyMatrices(this.dummy.matrix, this.local.matrix);
      b.head.setMatrixAt(index, this.matrix);
      b.head.setColorAt(index, this.tint);
      for (let leg = 0; leg < 4; leg++) {
        this.local.position.set(...b.model.legs[leg]);
        this.local.rotation.set(
          dead
            ? 0.5
            : Math.sin(a.phase + (leg === 0 || leg === 3 ? 0 : Math.PI)) *
                stride,
          0,
          0,
        );
        this.local.updateMatrix();
        this.matrix.multiplyMatrices(this.dummy.matrix, this.local.matrix);
        b.legs.setMatrixAt(index * 4 + leg, this.matrix);
        b.legs.setColorAt(index * 4 + leg, this.tint);
      }
    }
    for (const [id, b] of this.batches) {
      const count = counts.get(id) ?? 0;
      for (const [mesh, n] of [
        [b.body, count],
        [b.head, count],
        [b.legs, count * 4],
      ] as const) {
        mesh.count = n;
        mesh.visible = n > 0;
        if (n) {
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      }
    }
  }
  clear(): void {
    for (const b of this.batches.values())
      for (const m of [b.body, b.head, b.legs]) {
        m.count = 0;
        m.visible = false;
      }
  }
  dispose(): void {
    this.group.removeFromParent();
    for (const b of this.batches.values()) {
      b.model.body.dispose();
      b.model.head.dispose();
      b.model.leg.dispose();
      b.body.dispose();
      b.head.dispose();
      b.legs.dispose();
    }
    this.material.dispose();
  }
}
