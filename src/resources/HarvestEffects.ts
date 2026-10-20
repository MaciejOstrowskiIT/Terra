import * as THREE from "three/webgpu";
import { seededRandom } from "../utils/SeededRandom";
import type { DetailResources, TerrainChunk } from "../world/TerrainChunk";
import type { HarvestTarget, HarvestChunk } from "./ResourceTargeting";
import type { ResourceKind } from "./ResourceIdentity";

interface FallingTree {
  root: THREE.Group;
  start: number;
  yaw: number;
  baseY: number;
  axis: THREE.Vector3;
}
interface Reaction {
  chunk: HarvestChunk;
  id: string;
  start: number;
  key: string;
}
export interface HarvestFeedback {
  hit(target: HarvestTarget, now: number): void;
  destroy(target: HarvestTarget, direction: THREE.Vector3, now: number): void;
  update(now: number, dt: number): void;
  clear(): void;
  dropChunk(key: string): void;
}

/** Fixed pools: 8 temporary trees and 128 visual fragments, no physics bodies. */
export class HarvestEffects implements HarvestFeedback {
  readonly group = new THREE.Group();
  private trees: FallingTree[] = [];
  private reactions = new Map<string, Reaction>();
  private particleMaterial = new THREE.MeshStandardNodeMaterial({
    color: "#ffffff",
    roughness: 1,
    flatShading: true,
  });
  private particles: THREE.InstancedMesh;
  private readonly capacity = 128;
  private until = new Float64Array(128);
  private positions = new Float32Array(128 * 3);
  private velocities = new Float32Array(128 * 3);
  private sizes = new Float32Array(128);
  private floors = new Float32Array(128);
  private cursor = 0;
  private treeCursor = 0;
  private dummy = new THREE.Object3D();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private yawRotation = new THREE.Quaternion();
  private color = new THREE.Color();
  constructor(scene: THREE.Scene, assets: DetailResources) {
    for (let i = 0; i < 8; i++) {
      const root = new THREE.Group();
      root.add(
        new THREE.Mesh(assets.geometries.tree, assets.materials.tree),
        new THREE.Mesh(assets.geometries.trunk, assets.materials.trunk),
      );
      root.visible = false;
      this.group.add(root);
      this.trees.push({
        root,
        start: -Infinity,
        yaw: 0,
        baseY: 0,
        axis: new THREE.Vector3(1, 0, 0),
      });
    }
    this.particles = new THREE.InstancedMesh(
      assets.geometries.rock,
      this.particleMaterial,
      1024,
    );
    this.particles.count = this.capacity;
    this.particles.frustumCulled = false;
    for (let i = 0; i < this.capacity; i++) {
      this.particles.setMatrixAt(i, this.zero);
      this.particles.setColorAt(i, this.color.set("#a6a899"));
    }
    this.group.add(this.particles);
    scene.add(this.group);
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ): Promise<void> {
    this.trees[0].root.visible = true;
    try {
      await renderer.compileAsync(this.group, camera, scene);
    } finally {
      this.trees[0].root.visible = false;
      this.particles.visible = false;
    }
  }
  hit(target: HarvestTarget, now: number): void {
    const { resource, chunk } = target;
    this.reactions.set(resource.id, {
      chunk,
      id: resource.id,
      start: now,
      key: `${resource.chunkX},${resource.chunkZ}`,
    });
    this.debris(
      target.point,
      resource.kind,
      now,
      `${resource.id}:${now.toFixed(3)}`,
      5,
      0.06,
      resource.detail.y,
    );
  }
  destroy(target: HarvestTarget, direction: THREE.Vector3, now: number): void {
    const { resource, chunk } = target,
      d = resource.detail;
    this.reactions.delete(resource.id);
    const x = chunk.group.position.x + d.x,
      z = chunk.group.position.z + d.z;
    if (resource.kind === "tree" && d.decoration !== "log") {
      const tree = this.trees[this.treeCursor++ % this.trees.length];
      tree.start = now;
      tree.yaw = d.rotation;
      tree.baseY = d.y;
      tree.axis.set(direction.z, 0, -direction.x).normalize();
      if (tree.axis.lengthSq() < 0.1) tree.axis.set(1, 0, 0);
      tree.root.position.set(x, d.y, z);
      tree.root.scale.set(d.scale, d.scale * (0.8 + d.tint * 0.4), d.scale);
      tree.root.quaternion.setFromAxisAngle(
        THREE.Object3D.DEFAULT_UP,
        tree.yaw,
      );
      tree.root.visible = true;
    }
    this.debris(
      new THREE.Vector3(x, d.y + (resource.kind === "rock" ? 0.7 : 1), z),
      resource.kind,
      now,
      resource.id,
      18,
      resource.kind === "rock" ? 0.28 : 0.12,
      d.y,
    );
  }
  private debris(
    point: THREE.Vector3,
    kind: ResourceKind,
    now: number,
    seed: string,
    count: number,
    scale: number,
    floor: number,
  ): void {
    const random = seededRandom(seed);
    for (let n = 0; n < count; n++) {
      const i = this.cursor++ % this.capacity,
        j = i * 3;
      this.until[i] = now + 0.7 + random() * 0.9;
      this.sizes[i] = scale * (0.6 + random());
      this.floors[i] = floor;
      this.positions[j] = point.x;
      this.positions[j + 1] = point.y;
      this.positions[j + 2] = point.z;
      this.velocities[j] = (random() - 0.5) * 5;
      this.velocities[j + 1] = 1.5 + random() * 3;
      this.velocities[j + 2] = (random() - 0.5) * 5;
      this.color
        .set(
          kind === "tree" ? "#ab8052" : kind === "bush" ? "#91ad62" : "#9b9f94",
        )
        .multiplyScalar(0.8 + random() * 0.4);
      this.particles.setColorAt(i, this.color);
    }
    this.particles.instanceColor!.needsUpdate = true;
  }
  update(now: number, dt: number): void {
    for (const [id, reaction] of this.reactions) {
      const t = (now - reaction.start) / 0.3;
      if (t >= 1) {
        reaction.chunk.setResourceReaction(id, 0);
        this.reactions.delete(id);
      } else
        reaction.chunk.setResourceReaction(
          id,
          Math.sin(t * Math.PI * 3) * (1 - t),
        );
    }
    for (const tree of this.trees) {
      if (!tree.root.visible) continue;
      const t = (now - tree.start) / 2.2;
      if (t >= 1) {
        tree.root.visible = false;
        continue;
      }
      this.yawRotation.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, tree.yaw);
      tree.root.quaternion
        .setFromAxisAngle(tree.axis, Math.min(1.62, t * t * 2.4))
        .multiply(this.yawRotation);
      tree.root.position.y = tree.baseY - Math.max(0, t - 0.7) * 3;
    }
    let changed = false,
      active = false;
    for (let i = 0; i < this.capacity; i++) {
      if (!this.until[i]) continue;
      if (now >= this.until[i]) {
        this.until[i] = 0;
        this.particles.setMatrixAt(i, this.zero);
        changed = true;
        continue;
      }
      active = true;
      const j = i * 3;
      this.velocities[j + 1] -= 9.81 * dt;
      for (let axis = 0; axis < 3; axis++)
        this.positions[j + axis] += this.velocities[j + axis] * dt;
      if (this.positions[j + 1] < this.floors[i] + 0.1) {
        this.positions[j + 1] = this.floors[i] + 0.1;
        this.velocities[j + 1] = Math.abs(this.velocities[j + 1]) * 0.25;
      }
      this.dummy.position.set(
        this.positions[j],
        this.positions[j + 1],
        this.positions[j + 2],
      );
      this.dummy.rotation.set(now * 2 + i, now + i, now * 0.7);
      this.dummy.scale.setScalar(
        this.sizes[i] * Math.min(1, (this.until[i] - now) * 3),
      );
      this.dummy.updateMatrix();
      this.particles.setMatrixAt(i, this.dummy.matrix);
      changed = true;
    }
    if (changed) this.particles.instanceMatrix.needsUpdate = true;
    this.particles.visible = active;
  }
  dropChunk(key: string): void {
    for (const [id, reaction] of this.reactions)
      if (reaction.key === key) this.reactions.delete(id);
  }
  clear(): void {
    for (const reaction of this.reactions.values())
      reaction.chunk.setResourceReaction(reaction.id, 0);
    this.reactions.clear();
    this.trees.forEach((tree) => {
      tree.root.visible = false;
    });
    this.until.fill(0);
    for (let i = 0; i < this.capacity; i++)
      this.particles.setMatrixAt(i, this.zero);
    this.particles.instanceMatrix.needsUpdate = true;
    this.particles.visible = false;
  }
  dispose(): void {
    this.clear();
    this.group.removeFromParent();
    this.particles.dispose();
    this.particleMaterial.dispose();
    this.group.clear();
  }
}
