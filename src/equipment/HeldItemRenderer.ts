import * as THREE from "three/webgpu";
import type { EquipmentService } from "./EquipmentService";
import type { CombatAnimation } from "../combat/CombatTypes";
import { HeldItemGeometry } from "./held-items/HeldItemGeometry";
import { createHeldItemMaterials } from "./held-items/HeldItemMaterials";
import { createHeldItemModels } from "./held-items/createHeldItemModels";
import type { HeldItemModel } from "./held-items/HeldItemTypes";

/** Camera-relative visual props only; never included in physics or target lists. */
export class HeldItemRenderer {
  readonly fishingTip = new THREE.Vector3();
  fishingReel = false;
  fishingCharge = 0;
  readonly root = new THREE.Group();

  private readonly geometry = new HeldItemGeometry();
  private readonly materials = createHeldItemMaterials();
  private readonly models: Map<string, HeldItemModel>;
  private selected = "";
  private switchedAt = 0;
  private swingAt = -10;
  private elapsed = 0;
  private blockBlend = 0;
  private readonly targetPosition = new THREE.Vector3();
  private readonly targetRotation = new THREE.Vector3();

  constructor(
    private equipment: EquipmentService,
    private camera: THREE.PerspectiveCamera,
    scene: THREE.Scene,
  ) {
    this.models = createHeldItemModels(this.geometry, this.materials);
    for (const item of this.models.values()) {
      item.group.visible = false;
      this.root.add(item.group);
    }
    this.root.position.set(0.39, -0.34, -0.65);
    this.root.scale.setScalar(0.8);
    camera.add(this.root);
    scene.add(camera);
  }

  swing(): void {
    this.swingAt = this.elapsed;
  }

  update(
    dt: number,
    speed: number,
    visible: boolean,
    animation?: CombatAnimation,
  ): void {
    this.elapsed += dt;
    const model = this.equipment.definition.equipment?.model ?? "";
    if (model !== this.selected) {
      this.selected = model;
      this.switchedAt = this.elapsed;
      for (const [id, item] of this.models) item.group.visible = id === model;
    }
    const activeItem = this.models.get(model);
    this.root.visible = visible && Boolean(activeItem);
    if (!this.root.visible || !activeItem) return;

    // Globalne animacje ręki: identyczne wejście jak przed refaktoryzacją.
    const t = this.elapsed - this.swingAt;
    const appear = Math.min(1, (this.elapsed - this.switchedAt) / 0.18);
    let swing = t >= 0 && t < 0.4 ? Math.sin((t / 0.4) * Math.PI) : 0;
    let windup = 0;
    if (animation) {
      const p = animation.progress;
      if (animation.phase === "windup") windup = Math.sin((p * Math.PI) / 2);
      else if (animation.phase === "active")
        windup = Math.cos((p * Math.PI) / 2);

      if (animation.phase === "active") swing = Math.sin((p * Math.PI) / 2);
      else if (animation.phase === "recovery")
        swing = Math.cos((p * Math.PI) / 2);
      else swing = 0;
    }

    const sway = Math.min(1, speed / 5);
    this.root.position.set(
      0.39 + Math.sin(this.elapsed * 7) * 0.012 * sway - swing * 0.13,
      -0.34 +
        Math.abs(Math.cos(this.elapsed * 7)) * 0.012 * sway -
        (1 - appear) * 0.35 -
        swing * 0.06,
      -0.65 - swing * 0.08,
    );
    this.root.rotation.set(
      -swing * 0.8,
      0.1 + swing * 0.25,
      -swing * 0.7 + Math.sin(this.elapsed * 3) * 0.008,
    );
    this.root.rotation.x += windup * 0.45;
    if (animation?.style === "thrust") {
      this.root.position.z -= swing * 0.38;
      this.root.rotation.set(-0.6 + windup * 0.2, 0.1, -0.2);
    }

    this.blockBlend +=
      (Number(Boolean(animation?.blocking)) - this.blockBlend) *
      (1 - Math.exp(-dt * 18));
    this.root.position.lerp(
      this.targetPosition.set(0.12, -0.22, -0.48),
      this.blockBlend,
    );
    this.targetRotation.set(-0.15, 0.1, 1.05);
    this.root.rotation.x +=
      (this.targetRotation.x - this.root.rotation.x) * this.blockBlend;
    this.root.rotation.y +=
      (this.targetRotation.y - this.root.rotation.y) * this.blockBlend;
    this.root.rotation.z +=
      (this.targetRotation.z - this.root.rotation.z) * this.blockBlend;

    const draw =
      animation?.phase === "drawing"
        ? (animation.draw ?? 0)
        : animation?.phase === "release"
          ? (1 - animation.progress) * 0.08
          : 0;
    if (model === "bow") {
      // Keep the sight line clear, including at full draw and on portrait viewports.
      const halfWidth =
        Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) *
        this.camera.aspect *
        0.9;
      this.root.position.set(
        Math.min(0.29, halfWidth * 0.7),
        -0.2 + draw * 0.035 - (1 - appear) * 0.2,
        -0.9 + draw * 0.025,
      );
      this.root.rotation.set(0, 0, -0.08);
    }
    if (animation?.hit) {
      this.root.position.y -= animation.hit * 0.12;
      this.root.rotation.z += animation.hit * 0.4;
    }
    this.root.scale.setScalar(model === "bow" ? 0.65 : 0.8);
    if (model === "rod") {
      this.root.rotation.x +=
        this.fishingCharge * 0.2 +
        Math.sin(this.elapsed * 12) * (this.fishingReel ? 0.025 : 0);
    }

    // Modele same animują detale (płomień, kołowrotek, cięciwa itd.).
    activeItem.update?.({
      dt,
      elapsed: this.elapsed,
      draw,
      drawing: animation?.phase === "drawing",
      fishingCharge: this.fishingCharge,
      fishingReel: this.fishingReel,
    });
    if (model === "rod" && activeItem.tip) {
      activeItem.tip.getWorldPosition(this.fishingTip);
    }
  }

  async warm(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ): Promise<void> {
    const rootWasVisible = this.root.visible;
    const previouslyVisible = new Map<string, boolean>();
    for (const [id, item] of this.models) {
      previouslyVisible.set(id, item.group.visible);
      item.group.visible = true;
    }
    this.root.visible = true;
    try {
      await renderer.compileAsync(this.root, camera, scene);
    } finally {
      this.root.visible = rootWasVisible;
      for (const [id, item] of this.models) {
        item.group.visible = previouslyVisible.get(id) ?? false;
      }
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.geometry.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
    this.models.clear();
  }
}
