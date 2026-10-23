import type * as THREE from "three/webgpu";
import type { BuildingService } from "./BuildingService";
import { BuildingPhysics } from "./BuildingPhysics";
import { BuildingRenderer } from "./BuildingRenderer";
import { buildingRegistry } from "./BuildingRegistry";
import type { PlacedBuilding } from "./BuildingTypes";
import { profiler } from "../profiling/PerformanceProfiler";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { InteractionSystem } from "../interaction/InteractionSystem";
export class BuildingWorld {
  toggleGuard: (p: PlacedBuilding, progress: number) => boolean = () => true;
  readonly physics: BuildingPhysics;
  readonly renderer: BuildingRenderer;
  private center = "";
  private revision = -1;
  private seed = "";
  constructor(
    private service: BuildingService,
    physics: PhysicsWorld,
    scene: THREE.Scene,
    interaction: InteractionSystem,
  ) {
    this.physics = new BuildingPhysics(physics, service, interaction);
    this.renderer = new BuildingRenderer(scene);
    service.onRemoved = (pieces) =>
      this.renderer.collapse(
        pieces.filter(
          (p) =>
            p.type !== "loot-bag" &&
            this.renderer.batches.get(p.type)?.ids.includes(p.id),
        ),
        performance.now() / 1000,
      );
  }
  update(
    camera: THREE.Vector3,
    player: THREE.Vector3,
    radius: number,
    now: number,
    dt: number,
    simulationDistance = 160,
  ): void {
    if (this.seed !== this.service.seed) {
      this.seed = this.service.seed;
      this.clear();
    }
    const physicalRadius = simulationDistance > 192 ? 2 : 1;
    const key = `${Math.floor(camera.x / 128)},${Math.floor(camera.z / 128)}:${Math.floor(player.x / 128)},${Math.floor(player.z / 128)}:${radius}:${physicalRadius}`;
    if (key !== this.center || this.revision !== this.service.revision) {
      this.center = key;
      this.revision = this.service.revision;
      const visuals = new Map(
        this.service
          .nearby(camera.x, camera.z, radius + 6)
          .filter(
            (p) =>
              Math.hypot(p.position[0] - camera.x, p.position[2] - camera.z) <
              radius + 6,
          )
          .map((p) => [p.id, p]),
      );
      const physical = this.service
        .nearby(player.x, player.z, physicalRadius * 128 + 62)
        .filter(
          (p) =>
            Math.abs(
              Math.floor(p.position[0] / 128) - Math.floor(player.x / 128),
            ) <= physicalRadius &&
            Math.abs(
              Math.floor(p.position[2] / 128) - Math.floor(player.z / 128),
            ) <= physicalRadius,
        );
      for (const p of physical) visuals.set(p.id, p);
      this.physics.reconcile(physical);
      this.renderer.rebuild([...visuals.values()]);
      profiler.setCounter(
        "buildings.activeLadders",
        physical.filter((p) => buildingRegistry.get(p.type)?.climb).length,
      );
      profiler.setCounter(
        "buildings.hatchColliders",
        physical.reduce(
          (n, p) =>
            n +
            (buildingRegistry.get(p.type)?.hinge
              ? (this.physics.active.get(p.id)?.length ?? 0)
              : 0),
          0,
        ),
      );
    }
    this.renderer.update(now, dt, player, (p, progress) => {
      if (!this.toggleGuard(p, progress)) return false;
      this.physics.animateDoor(p, progress);
      return true;
    });
  }
  clear(): void {
    this.center = "";
    this.revision = -1;
    this.physics.clear();
    this.renderer.clear();
  }
  dispose(): void {
    this.service.onRemoved = () => {};
    this.physics.clear();
    this.renderer.dispose();
  }
}
