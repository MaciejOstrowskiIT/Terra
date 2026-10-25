import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three/webgpu";
import {
  SOLID_MASK,
  groups,
  Layers,
  type PhysicsWorld,
} from "../physics/PhysicsWorld";

export interface Interactable {
  kind?: "food" | "carcass" | "vehicle";
  range?: number;
  prompt: string;
  interact: () => void;
  secondary?: () => void;
}
/** The nearest physics hit wins, so terrain and solid obstacles occlude targets. */
export class InteractionSystem {
  readonly targets = new Map<number, Interactable>();
  current: Interactable | null = null;
  readonly maxDistance = 3;
  private direction = new THREE.Vector3();
  constructor(
    private physics: PhysicsWorld,
    private camera: THREE.PerspectiveCamera,
  ) {}
  update(exclude: RAPIER.Collider): void {
    this.camera.getWorldDirection(this.direction);
    const hit = this.physics.world.castRay(
      new RAPIER.Ray(this.camera.position, this.direction),
      this.maxDistance,
      true,
      undefined,
      groups(Layers.player, (SOLID_MASK & ~Layers.vehicle) | Layers.food),
      exclude,
    );
    const target = hit ? this.targets.get(hit.collider.handle) : undefined;
    this.current =
      hit &&
      target &&
      hit.timeOfImpact <=
        Math.min(this.maxDistance, target.range ?? this.maxDistance)
        ? target
        : null;
  }
  interact(secondary = false): void {
    if (secondary && this.current?.secondary) this.current.secondary();
    else this.current?.interact();
  }
}

export class SpawnBeacon {
  private group = new THREE.Group();
  private geometry = new THREE.CylinderGeometry(0.27, 0.38, 1.45, 6);
  private capGeometry = new THREE.OctahedronGeometry(0.23);
  private material = new THREE.MeshStandardNodeMaterial({
    color: "#60705b",
    roughness: 0.7,
  });
  private capMaterial = new THREE.MeshStandardNodeMaterial({
    color: "#d3ebbc",
    emissive: "#8ba56b",
    emissiveIntensity: 0.8,
  });
  private collider: RAPIER.Collider;
  constructor(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    interaction: InteractionSystem,
    x: number,
    y: number,
    z: number,
    onInteract: () => void,
  ) {
    const base = new THREE.Mesh(this.geometry, this.material);
    base.position.y = 0.725;
    const cap = new THREE.Mesh(this.capGeometry, this.capMaterial);
    cap.position.y = 1.65;
    this.group.add(base, cap);
    this.group.position.set(x, y, z);
    scene.add(this.group);
    this.collider = physics.world.createCollider(
      RAPIER.ColliderDesc.cylinder(0.9, 0.38)
        .setTranslation(x, y + 0.9, z)
        .setCollisionGroups(groups(Layers.interactable)),
    );
    interaction.targets.set(this.collider.handle, {
      prompt: "Inspect survey beacon",
      interact: onInteract,
    });
  }
  dispose(physics: PhysicsWorld, interaction: InteractionSystem): void {
    interaction.targets.delete(this.collider.handle);
    physics.world.removeCollider(this.collider, false);
    this.group.removeFromParent();
    this.geometry.dispose();
    this.capGeometry.dispose();
    this.material.dispose();
    this.capMaterial.dispose();
  }
}
