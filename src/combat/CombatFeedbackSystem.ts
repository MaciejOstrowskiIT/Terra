import { uiBindings } from "../ui/react/bridge/UIBindings";
import * as THREE from "three/webgpu";
import type { DamageResult } from "./CombatTypes";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { AnimalAudio } from "../wildlife/AnimalAudio";
import type { AnimalDefinition } from "../wildlife/AnimalRegistry";
import type { FirstPersonCameraController } from "../player/FirstPersonCameraController";
import type { Vec3 } from "../building/BuildingRegistry";
import type { CombatHit, HitboxSystem } from "./HitboxSystem";
import { buildingRegistry } from "../building/BuildingRegistry";
interface Particle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  remaining: number;
}
interface NumberLabel {
  node: HTMLElement;
  position: THREE.Vector3;
  remaining: number;
}
export class CombatFeedbackSystem {
  private particles: Particle[] = Array.from({ length: 48 }, () => ({
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    remaining: 0,
  }));
  private labels: NumberLabel[] = [];
  private geometry = new THREE.IcosahedronGeometry(0.025, 0);
  private material = new THREE.MeshBasicNodeMaterial({ color: "#e2c596" });
  private mesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private projected = new THREE.Vector3();
  private crosshair = document.querySelector<HTMLElement>(".crosshair")!;
  private hitTime = 0;
  private hurtTime = 0;
  private root = document.getElementById("combat-feedback")!;
  private uiProgressAt = 0;
  private status: HTMLElement;
  private direction: HTMLElement;
  private target = document.getElementById("animal-target")!;
  private elapsed = 0;
  private hudObserver?: ResizeObserver;
  private positionShotPower = () => {
    const hud = document.getElementById("gathering-hud");
    if (!hud) return;
    const bounds = hud.getBoundingClientRect();
    if (bounds.height > 0)
      this.root.style.setProperty(
        "--shot-power-bottom",
        `${innerHeight - bounds.top + 8}px`,
      );
  };
  private debugGeometry = new THREE.BufferGeometry();
  private debugMaterial = new THREE.LineBasicNodeMaterial({
    color: "#dba973",
    depthTest: false,
  });
  private debugLines = new THREE.LineSegments(
    this.debugGeometry,
    this.debugMaterial,
  );
  constructor(
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private store: WorldMutationStore,
    private animals: {
      readonly audio: Pick<AnimalAudio, "playCombat">;
      readonly active: ReadonlyMap<
        string,
        { readonly ai: { readonly definition: AnimalDefinition } }
      >;
    },
    private look: FirstPersonCameraController,
  ) {
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, 1024);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.debugLines.frustumCulled = false;
    this.debugLines.visible = false;
    this.debugLines.renderOrder = 30;
    scene.add(this.mesh, this.debugLines);
    this.status = this.root.querySelector("#combat-action")!;
    this.direction = this.root.querySelector("#damage-direction")!;
    const hud = document.getElementById("gathering-hud");
    if (hud && typeof ResizeObserver !== "undefined") {
      this.hudObserver = new ResizeObserver(this.positionShotPower);
      this.hudObserver.observe(hud);
    }
    window.addEventListener("resize", this.positionShotPower);
    this.positionShotPower();
    for (let i = 0; i < 12; i++) {
      const node = document.getElementById("combat-number-" + i)!;
      this.labels.push({ node, position: new THREE.Vector3(), remaining: 0 });
    }
  }
  sound(event: "swing" | "draw" | "release" | "impact", position: Vec3): void {
    this.animals.audio.playCombat(event, position, [
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
    ]);
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
  ): Promise<void> {
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(0, this.dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.count = 1;
    try {
      await renderer.compileAsync(this.mesh, this.camera, scene);
    } finally {
      this.mesh.count = 0;
    }
  }
  impact(position: Vec3): void {
    let count = 0;
    for (const p of this.particles) {
      if (p.remaining > 0) continue;
      p.position.set(...position);
      p.velocity.set(
        (Math.random() - 0.5) * 2,
        Math.random() * 2,
        (Math.random() - 0.5) * 2,
      );
      p.remaining = 0.25 + Math.random() * 0.2;
      if (++count === 5) break;
    }
    this.sound("impact", position);
  }
  result(result: DamageResult): void {
    if (!result.applied) return;
    const e = result.event;
    if (e.attackerId === "player") {
      this.hitTime = 0.18;
      uiBindings.class("crosshair", "combat-confirmed", true);
      if (this.store.combatSettings.floatingNumbers && result.damage > 0) {
        const label =
          this.labels.find((n) => n.remaining <= 0) ?? this.labels[0];
        label.position.set(...e.position);
        label.remaining = 0.8;
        uiBindings.text(
          label.node.id,
          `${Math.round(result.damage)}${e.location === "head" ? " HEAD" : ""}`,
        );
        uiBindings.class(label.node.id, "headshot", e.location === "head");
      }
    }
    if (e.targetId === "player") {
      this.hurtTime = 0.65;
      const dx = e.sourcePosition[0] - this.camera.position.x,
        dz = e.sourcePosition[2] - this.camera.position.z,
        angle = Math.atan2(dx, -dz) + this.look.yaw;
      this.direction.style.setProperty("--damage-angle", `${angle}rad`);
      uiBindings.hidden("damage-direction", false);
      this.notice(
        result.dodged
          ? "DODGED"
          : result.guardBroken
            ? "GUARD BROKEN"
            : result.blocked
              ? "BLOCKED"
              : `−${Math.ceil(result.damage)} HEALTH`,
      );
      if (this.store.combatSettings.cameraShake && !result.dodged)
        this.look.shake(0.25, result.blocked ? 0.004 : 0.012);
    }
    if (result.damage > 0) this.impact(e.position);
  }
  notice(text: string): void {
    uiBindings.text("combat-notice", text);
    this.hurtTime = Math.max(this.hurtTime, 0.65);
  }
  step(dt: number): void {
    this.hitTime -= dt;
    if (this.hitTime <= 0)
      uiBindings.class("crosshair", "combat-confirmed", false);
    this.hurtTime -= dt;
    if (this.hurtTime <= 0) {
      uiBindings.hidden("damage-direction", true);
      uiBindings.text("combat-notice", "");
    }
    for (const p of this.particles)
      if (p.remaining > 0) {
        p.remaining -= dt;
        p.velocity.y -= 5 * dt;
        p.position.addScaledVector(p.velocity, dt);
      }
    for (const n of this.labels)
      if (n.remaining > 0) {
        n.remaining -= dt;
        n.position.y += dt * 0.5;
      }
  }
  action(text: string, progress: number, shotPower = false): void {
    uiBindings.hidden("combat-action", !text);
    uiBindings.class("combat-action", "shot-power", shotPower);
    uiBindings.text("combat-action-text", text);
    const now = performance.now();
    if (now - this.uiProgressAt >= 33 || progress === 0 || progress === 1) {
      this.uiProgressAt = now;
      uiBindings.attribute("combat-progress", "value", String(progress));
    }
  }
  render(
    dt: number,
    enabled: boolean,
    hit: CombatHit | null,
    hitboxes: HitboxSystem,
  ): void {
    uiBindings.class("combat-feedback", "combat-disabled", !enabled);
    let i = 0;
    for (const p of this.particles)
      if (p.remaining > 0) {
        this.dummy.position.copy(p.position);
        this.dummy.scale.setScalar(Math.max(0.1, p.remaining * 2));
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i++, this.dummy.matrix);
      }
    this.mesh.count = i;
    if (i) this.mesh.instanceMatrix.needsUpdate = true;
    for (const n of this.labels) {
      const hidden =
        n.remaining <= 0 ||
        !enabled ||
        !this.store.combatSettings.floatingNumbers;
      uiBindings.hidden(n.node.id, hidden);
      if (hidden) continue;
      this.projected.copy(n.position).project(this.camera);
      const offscreen = this.projected.z > 1 || this.projected.z < -1;
      uiBindings.hidden(n.node.id, offscreen);
      if (!offscreen) {
        n.node.style.transform = `translate(${(this.projected.x * 0.5 + 0.5) * innerWidth}px,${(-this.projected.y * 0.5 + 0.5) * innerHeight}px)`;
        n.node.style.opacity = String(Math.min(1, n.remaining * 3));
      }
    }
    const targetHidden =
      !enabled ||
      !hit ||
      !["animal", "carcass", "structure"].includes(hit.kind);
    uiBindings.hidden("animal-target", targetHidden);
    if (!targetHidden && hit) {
      const animal = this.store.wildlife.records.get(hit.id),
        piece = this.store.buildings.get(hit.id);
      const max = animal
          ? (this.animals.active.get(hit.id)?.ai.definition.health ?? 1)
          : piece
            ? buildingRegistry.get(piece.type)!.health
            : 1,
        health = animal?.health ?? piece?.health ?? 0;
      uiBindings.text(
        "animal-name",
        animal
          ? (this.animals.active.get(hit.id)?.ai.definition.name ?? "Animal")
          : piece
            ? buildingRegistry.get(piece.type)!.name
            : "Target",
      );
      uiBindings.text(
        "animal-health-text",
        animal?.dead ? "CARCASS" : `${Math.ceil(health)} / ${max}`,
      );
      uiBindings.style(
        "animal-health-fill",
        "transform",
        `scaleX(${health / max})`,
      );
      uiBindings.text(
        "animal-action",
        animal?.dead
          ? "E / LMB · harvest carcass"
          : `${hit.location.toUpperCase()} · ${hit.distance.toFixed(1)} m`,
      );
    }
    this.debugLines.visible = hitboxes.debug;
    this.elapsed += dt;
    if (hitboxes.debug && this.elapsed > 0.1) {
      this.elapsed = 0;
      const vertices: number[] = [];
      for (const line of hitboxes.debugSegments)
        vertices.push(...line.from, ...line.to);
      this.debugGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(vertices, 3),
      );
    }
  }
  clear(): void {
    for (const p of this.particles) p.remaining = 0;
    for (const n of this.labels) {
      n.remaining = 0;
      uiBindings.hidden(n.node.id, true);
    }
    this.hitTime = 0;
    this.hurtTime = 0;
    uiBindings.hidden("damage-direction", true);
    uiBindings.text("combat-notice", "");
    uiBindings.class("crosshair", "combat-confirmed", false);
    uiBindings.hidden("animal-target", true);
    this.action("", 0);
  }
  dispose(): void {
    this.clear();
    this.hudObserver?.disconnect();
    window.removeEventListener("resize", this.positionShotPower);
    uiBindings.hidden("combat-action", true);
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.debugLines.removeFromParent();
    this.debugGeometry.dispose();
    this.debugMaterial.dispose();
  }
}
