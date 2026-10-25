import * as THREE from "three/webgpu";
import type { VehicleStore, VehicleRecord } from "./VehicleStore";
import { vehicleRegistry } from "./VehicleRegistry";
import {
  vehicleGeometry,
  vehicleModelParts,
  type VehicleModelPart,
} from "./VehicleModels";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { InteractionSystem } from "../interaction/InteractionSystem";
import RAPIER from "@dimforge/rapier3d-compat";
import { groups, Layers } from "../physics/PhysicsWorld";
import { profiler } from "../profiling/PerformanceProfiler";
const angleDelta = (to: number, from: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));
export class VehicleWorld {
  private geometry = new Map<string, THREE.BufferGeometry>();
  private partGeometry = new Map<VehicleModelPart, THREE.BufferGeometry>();
  private material = new THREE.MeshStandardNodeMaterial({
    vertexColors: true,
    roughness: 0.9,
    flatShading: true,
  });
  private meshes = new Map<
    string,
    {
      mesh: THREE.Mesh;
      collider: RAPIER.Collider;
      record: VehicleRecord;
      hull?: RAPIER.Collider;
      lean: number;
      parts: { mesh: THREE.Mesh; definition: VehicleModelPart }[];
    }
  >();
  constructor(
    private scene: THREE.Scene,
    private store: VehicleStore,
    private physics: PhysicsWorld,
    private interaction: InteractionSystem,
    private enter: (id: string) => void,
    private authoritative: boolean,
    private pickup?: (id: string) => void,
  ) {}
  update(dt: number, camera: THREE.Camera, physicsAlpha = 1): void {
    const desired = new Set<string>();
    for (const p of this.store.records.values()) {
      const d = vehicleRegistry.get(p.definition);
      if (
        !d ||
        Math.hypot(
          p.position[0] - camera.position.x,
          p.position[2] - camera.position.z,
        ) > 240
      )
        continue;
      desired.add(p.id);
      let entry = this.meshes.get(p.id);
      if (!entry) {
        let geometry = this.geometry.get(d.model);
        if (!geometry) {
          geometry = vehicleGeometry(d.model, true);
          this.geometry.set(d.model, geometry);
        }
        const mesh = new THREE.Mesh(geometry, this.material);
        mesh.rotation.order = "YXZ";
        mesh.name = d.name;
        mesh.position.set(...p.position);
        mesh.rotation.y = p.yaw;
        mesh.rotation.x = p.pitch ?? 0;
        mesh.rotation.z = p.roll ?? 0;
        const parts = vehicleModelParts(d.model).map((definition) => {
          let geometry = this.partGeometry.get(definition);
          if (!geometry) {
            geometry = definition.geometry();
            this.partGeometry.set(definition, geometry);
          }
          const part = new THREE.Mesh(geometry, this.material);
          part.name = definition.id;
          part.position.set(...definition.position);
          mesh.add(part);
          return { mesh: part, definition };
        });
        this.scene.add(mesh);
        // Query-only interaction shape; authoritative hull collision is owned by VehiclePhysics.
        const collider = this.physics.world.createCollider(
          RAPIER.ColliderDesc.cuboid(...d.collider.half)
            .setSensor(true)
            .setCollisionGroups(groups(Layers.food)),
        );
        this.interaction.targets.set(collider.handle, {
          kind: "vehicle",
          prompt: `Board ${d.name}${this.pickup ? " · Shift+E pack" : ""}`,
          interact: () => this.enter(p.id),
          ...(this.pickup ? { secondary: () => this.pickup!(p.id) } : {}),
        });
        const hull = this.authoritative
          ? undefined
          : this.physics.world.createCollider(
              RAPIER.ColliderDesc.cuboid(...d.collider.half).setCollisionGroups(
                groups(Layers.vehicle),
              ),
            );
        entry = { mesh, collider, record: p, hull, lean: 0, parts };
        this.meshes.set(p.id, entry);
      }
      entry.record = p;
      const previous = this.authoritative
        ? this.store.previousPoses.get(p.id)
        : undefined;
      const alpha = Math.max(0, Math.min(1, physicsAlpha));
      const x = previous
        ? previous.position[0] + (p.position[0] - previous.position[0]) * alpha
        : p.position[0];
      const y = previous
        ? previous.position[1] + (p.position[1] - previous.position[1]) * alpha
        : p.position[1];
      const z = previous
        ? previous.position[2] + (p.position[2] - previous.position[2]) * alpha
        : p.position[2];
      const yaw = previous
        ? previous.yaw + angleDelta(p.yaw, previous.yaw) * alpha
        : p.yaw;
      const pitch = previous
        ? previous.pitch + angleDelta(p.pitch ?? 0, previous.pitch) * alpha
        : (p.pitch ?? 0);
      const roll = previous
        ? previous.roll + angleDelta(p.roll ?? 0, previous.roll) * alpha
        : (p.roll ?? 0);
      const mesh = entry.mesh,
        blend =
          this.authoritative ||
          mesh.position.distanceTo({
            x: p.position[0],
            y: p.position[1],
            z: p.position[2],
          }) > 8
            ? 1
            : 1 - Math.exp(-dt * 12);
      mesh.position.x += (x - mesh.position.x) * blend;
      mesh.position.y += (y - mesh.position.y) * blend;
      mesh.position.z += (z - mesh.position.z) * blend;
      const turn = angleDelta(yaw, mesh.rotation.y);
      mesh.rotation.y += turn * blend;
      mesh.rotation.x += angleDelta(pitch, mesh.rotation.x) * blend;
      const baseRoll = mesh.rotation.z - entry.lean;
      // Angular speed, not a one-frame yaw delta: the latter alternated between
      // a tilt and zero whenever rendering ran faster than the 60 Hz simulation.
      const rate = dt > 0 ? (turn * blend) / dt : 0;
      const targetLean =
        d.type === "LAND"
          ? Math.max(
              -0.12,
              Math.min(
                0.12,
                -rate * Math.hypot(p.velocity[0], p.velocity[2]) * 0.08,
              ),
            )
          : 0;
      entry.lean += (targetLean - entry.lean) * (1 - Math.exp(-10 * dt));
      mesh.rotation.z =
        baseRoll + angleDelta(roll, baseRoll) * blend + entry.lean;
      entry.hull?.setTranslation(mesh.position);
      entry.hull?.setRotation(mesh.quaternion);
      entry.collider.setTranslation(mesh.position);
      entry.collider.setRotation(mesh.quaternion);
      for (const part of entry.parts) {
        const axis = part.definition.axis;
        part.mesh.rotation[axis] =
          (part.mesh.rotation[axis] + part.definition.radiansPerSecond * dt) %
          (Math.PI * 2);
      }
    }
    for (const [id, entry] of this.meshes)
      if (!desired.has(id)) {
        entry.mesh.removeFromParent();
        this.interaction.targets.delete(entry.collider.handle);
        this.physics.world.removeCollider(entry.collider, false);
        if (entry.hull) this.physics.world.removeCollider(entry.hull, false);
        this.meshes.delete(id);
      }
    profiler.setCounter("vehicles.rendered", this.meshes.size);
  }
  dispose(): void {
    for (const entry of this.meshes.values()) {
      entry.mesh.removeFromParent();
      this.interaction.targets.delete(entry.collider.handle);
      this.physics.world.removeCollider(entry.collider, false);
      if (entry.hull) this.physics.world.removeCollider(entry.hull, false);
    }
    this.meshes.clear();
    for (const g of this.geometry.values()) g.dispose();
    this.geometry.clear();
    for (const g of this.partGeometry.values()) g.dispose();
    this.partGeometry.clear();
    this.material.dispose();
  }
}
