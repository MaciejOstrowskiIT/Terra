import * as THREE from "three/webgpu";
import RAPIER from "@dimforge/rapier3d-compat";
import { groups, Layers, type PhysicsWorld } from "../physics/PhysicsWorld";
import type { ChunkManager } from "../world/ChunkManager";
import type { InteractionSystem } from "../interaction/InteractionSystem";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import type { SurvivalService, FoodKind } from "./SurvivalService";
export class FoodWorld {
  private active = new Map<string, RAPIER.Collider>();
  private extraMeshes = new Map<string, THREE.Mesh>();
  private elapsed = 1;
  private seed = "";
  constructor(
    private survival: SurvivalService,
    private chunks: ChunkManager,
    private physics: PhysicsWorld,
    private interaction: InteractionSystem,
    private scene: THREE.Scene,
  ) {}
  update(dt: number, position: THREE.Vector3): void {
    this.elapsed += dt;
    if (this.elapsed < 0.5) return;
    this.elapsed = 0;
    if (this.seed !== this.survival.seed) {
      this.clear();
      this.seed = this.survival.seed;
    }
    const wanted = new Map<
      string,
      { kind: FoodKind; x: number; y: number; z: number }
    >();
    for (const chunk of this.chunks.chunks.values())
      for (const n of chunk.foodInstances.values()) {
        const removed = this.survival.foodRemoved(n.id);
        chunk.setFoodRemoved(n.id, removed);
        const x = chunk.group.position.x + n.detail.x,
          z = chunk.group.position.z + n.detail.z;
        if (!removed && Math.hypot(x - position.x, z - position.z) < 24)
          wanted.set(n.id, { kind: n.kind, x, y: n.detail.y, z });
      }
    for (const n of this.survival.state.extraFoods) {
      const [x, y, z] = n.position,
        visible =
          !this.survival.foodRemoved(n.id) &&
          Math.hypot(x - position.x, z - position.z) < 150;
      let mesh = this.extraMeshes.get(n.id);
      if (visible && !mesh) {
        mesh = new THREE.Mesh(
          this.chunks.detailResources.geometries[n.kind],
          this.chunks.detailResources.materials[n.kind],
        );
        mesh.position.set(x, y, z);
        this.extraMeshes.set(n.id, mesh);
        this.scene.add(mesh);
      }
      if (mesh) mesh.visible = visible;
      if (visible && Math.hypot(x - position.x, z - position.z) < 24)
        wanted.set(n.id, { kind: n.kind, x, y, z });
    }
    for (const [id, c] of this.active)
      if (!wanted.has(id)) {
        this.interaction.targets.delete(c.handle);
        this.physics.world.removeCollider(c, false);
        this.active.delete(id);
      }
    for (const [id, n] of wanted)
      if (!this.active.has(id)) {
        const c = this.physics.world.createCollider(
          RAPIER.ColliderDesc.cuboid(
            0.42,
            n.kind === "berries" ? 0.5 : 0.3,
            0.42,
          )
            .setTranslation(n.x, n.y + (n.kind === "berries" ? 0.5 : 0.3), n.z)
            .setSensor(true)
            .setCollisionGroups(groups(Layers.food, Layers.player)),
        );
        this.active.set(id, c);
        this.interaction.targets.set(c.handle, {
          kind: "food",
          prompt: `Gather ${n.kind === "edible-plant" ? "edible greens" : n.kind}`,
          interact: () => {
            if (this.survival.collectFood(id, n.kind)) {
              this.elapsed = 1;
              this.update(0, position);
              this.interaction.current = null;
            }
          },
        });
      }
  }
  spawn(terrain: TerrainGenerator, position: THREE.Vector3): void {
    if (this.survival.state.extraFoods.length >= 100) return;
    for (const [i, kind] of (
      ["berries", "mushrooms", "edible-plant"] as FoodKind[]
    ).entries()) {
      const x = position.x + (i - 1) * 1.5,
        z = position.z - 2,
        y = terrain.height(x, z);
      const id = `f${this.survival.generationVersion}:${encodeURIComponent(this.survival.seed)}:extra:${this.survival.state.extraFoods.length}:${Math.floor(this.survival.clockMs)}`;
      this.survival.state.extraFoods.push({ id, kind, position: [x, y, z] });
    }
    this.survival.onChange(true);
    this.elapsed = 1;
  }
  clear(): void {
    for (const c of this.active.values()) {
      this.interaction.targets.delete(c.handle);
      this.physics.world.removeCollider(c, false);
    }
    this.active.clear();
    for (const mesh of this.extraMeshes.values()) mesh.removeFromParent();
    this.extraMeshes.clear();
  }
}
