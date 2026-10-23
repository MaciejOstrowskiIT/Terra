import * as THREE from "three/webgpu";
import RAPIER from "@dimforge/rapier3d-compat";
import { AnimalRenderer, type AnimalVisual } from "../wildlife/AnimalRenderer";
import { AnimalAIController } from "../wildlife/AnimalAIController";
import { animalRegistry } from "../wildlife/AnimalRegistry";
import { groups, Layers, type PhysicsWorld } from "../physics/PhysicsWorld";
import type { NearbyWorld } from "./GameplayState";
import type { NetworkWorld } from "./State";
import { InterpolationBuffer } from "./Interpolation";
/** Existing animal models consume replicated animation state. No AI tick or
 * client-side damage/reward calculation is performed. */
export class RemoteWildlife {
  readonly owners = new Map<number, string>();
  readonly active = new Map<
    string,
    AnimalVisual & { collider: RAPIER.Collider; id: string }
  >();
  private renderer: AnimalRenderer;
  private buffers = new Map<string, InterpolationBuffer>();
  private hud = document.createElement("div");
  constructor(
    scene: THREE.Scene,
    private physics: PhysicsWorld,
    private tickRate = 30,
    private delay = 120,
  ) {
    this.renderer = new AnimalRenderer(scene);
    this.hud.id = "animal-target";
    this.hud.hidden = true;
    this.hud.innerHTML =
      '<div><strong></strong><span></span></div><div class="animal-health"><i></i></div><small></small>';
    document.body.append(this.hud);
  }
  snapshot(animals: NearbyWorld["animals"]): void {
    const seen = new Set<string>();
    for (const net of animals) {
      const r = net.record,
        d = animalRegistry.get(r.species);
      if (!d) continue;
      seen.add(r.id);
      let a = this.active.get(r.id);
      if (!a) {
        const ai = new AnimalAIController(structuredClone(r), d),
          collider = this.physics.world.createCollider(
            RAPIER.ColliderDesc.capsule(
              Math.max(0.05, d.height / 2 - d.radius),
              d.radius,
            ).setCollisionGroups(groups(Layers.animal)),
          );
        a = {
          id: r.id,
          ai,
          collider,
          position: [...r.position],
          previous: [...r.position],
          deathAge: 0,
          phase: 0,
          display: new THREE.Vector3(...r.position),
          displayYaw: net.yaw,
        };
        this.active.set(r.id, a);
        this.buffers.set(
          r.id,
          new InterpolationBuffer(this.delay, this.tickRate, 80, 6),
        );
        this.owners.set(collider.handle, r.id);
      }
      Object.assign(a.ai.record, r);
      a.ai.machine.transition(net.state);
      a.ai.yaw = net.yaw;
      a.ai.speed = net.speed;
      a.previous = a.position;
      a.position = [...r.position];
      a.collider.setTranslation({
        x: r.position[0],
        y: r.position[1] + d.height / 2,
        z: r.position[2],
      });
      a.collider.setEnabled(!r.dead);
    }
    for (const [id, a] of this.active)
      if (!seen.has(id)) {
        this.physics.world.removeCollider(a.collider, false);
        this.owners.delete(a.collider.handle);
        this.active.delete(id);
        this.buffers.delete(id);
      }
  }
  update(dt: number, camera: THREE.Vector3): void {
    for (const a of this.active.values()) {
      const pose = this.buffers.get(a.id)?.sample(performance.now());
      if (pose) {
        a.position = [pose.x, pose.y, pose.z];
        a.ai.yaw = pose.yaw;
        a.ai.speed = pose.speed ?? a.ai.speed;
        a.ai.machine.transition(
          pose.state as import("../wildlife/AnimalRegistry").AnimalState,
        );
        a.display.set(pose.x, pose.y, pose.z);
        a.displayYaw = pose.yaw;
      }
      a.ai.hurt = Math.max(0, a.ai.hurt - dt);
      if (a.ai.record.dead) a.deathAge += dt;
      a.ai.machine.step(dt);
    }
    this.renderer.update(dt, this.active.values(), camera);
  }
  motion(state: NetworkWorld): void {
    for (const [id, p] of state.animals) {
      const a = this.active.get(id);
      if (!a) continue;
      a.position = [p.x, p.y, p.z];
      a.ai.record.position = [p.x, p.y, p.z];
      this.buffers.get(id)?.push(
        {
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          pitch: 0,
          tick: p.tick,
          seq: 0,
          state: p.state,
          health: p.health,
          stamina: 0,
          equipment: "",
          name: id,
          speed: p.speed,
        },
        performance.now(),
      );
      a.ai.yaw = p.yaw;
      a.ai.speed = p.speed;
      a.ai.machine.transition(
        p.state as import("../wildlife/AnimalRegistry").AnimalState,
      );
      a.ai.record.health = p.health;
      a.ai.record.dead = p.health <= 0;
      a.collider.setEnabled(p.health > 0);
      a.collider.setTranslation({
        x: p.x,
        y: p.y + a.ai.definition.height / 2,
        z: p.z,
      });
    }
  }
  target(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    range: number,
  ): string | null {
    let target: string | null = null,
      distance = range;
    for (const [id, a] of this.active) {
      const p = a.display,
        d = a.ai.definition,
        delta = new THREE.Vector3(
          p.x - origin.x,
          p.y + d.height * 0.5 - origin.y,
          p.z - origin.z,
        ),
        along = delta.dot(direction);
      if (
        along > 0 &&
        along < distance &&
        delta.lengthSq() - along * along < (d.radius + 0.35) ** 2
      ) {
        target = id;
        distance = along;
      }
    }
    return target;
  }
  dispose(): void {
    this.hud.remove();
    this.renderer.dispose();
    for (const a of this.active.values())
      this.physics.world.removeCollider(a.collider, false);
    this.active.clear();
    this.buffers.clear();
    this.owners.clear();
  }
  resetInterpolation(): void {
    for (const b of this.buffers.values()) b.reset();
  }
  get buffered(): number {
    return [...this.buffers.values()].reduce((n, b) => n + b.size, 0);
  }
  get corrections(): number {
    return [...this.buffers.values()].reduce((n, b) => n + b.corrections, 0);
  }
}
