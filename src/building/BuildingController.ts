import { vehicleRegistry } from "../vehicles/VehicleRegistry";
import * as THREE from "three/webgpu";
import RAPIER from "@dimforge/rapier3d-compat";
import type { BuildingService } from "./BuildingService";
import {
  buildingRegistry,
  type BuildingType,
  type Vec3,
} from "./BuildingRegistry";
import { snapPlacement, socketWorld, worldPoint } from "./BuildingSnapping";
import { pointInsideDeck, terrainPlacementCheck } from "./BuildingPhysics";
import type { BuildingWorld } from "./BuildingWorld";
import type { BuildingPlacement, PlacementResult } from "./BuildingTypes";
import { BuildingHUD } from "./BuildingHUD";
import { PLAYER_QUERY, Layers } from "../physics/PhysicsWorld";
import type { PlayerController } from "../player/PlayerController";
import type { InputManager } from "../core/InputManager";
import type { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
export class BuildingController {
  showSnapPoints = false;
  private snapGeometry = new THREE.SphereGeometry(0.065, 6, 4);
  private snapMaterial = new THREE.MeshBasicNodeMaterial({
    color: "#ffe29e",
    depthTest: false,
  });
  private snapMarkers = new THREE.InstancedMesh(
    this.snapGeometry,
    this.snapMaterial,
    256,
  );
  private markerMatrix = new THREE.Matrix4();
  active = false;
  demolishing = false;
  index = 0;
  rotation = 0;
  foundationLift = 0;
  candidate: BuildingPlacement | null = null;
  targetId: string | null = null;
  status: PlacementResult = { ok: false, error: "Aim at level ground." };
  readonly hud: BuildingHUD;
  additionalValidation: (p: BuildingPlacement) => PlacementResult = () => ({
    ok: true,
  });
  onMessage: (message: string) => void = () => {};
  private direction = new THREE.Vector3();
  private ray: RAPIER.Ray;
  private nextQuery = 0;
  private confirmId: string | null = null;
  private demoKey = "";
  private demoPlan: PlacementResult = { ok: false };
  private debugRevision = -1;
  constructor(
    readonly service: BuildingService,
    readonly world: BuildingWorld,
    private camera: THREE.PerspectiveCamera,
    private input: InputManager,
    private player: PlayerController,
    private terrain: TerrainPhysicsManager,
    private seaLevel: (x: number, z: number) => number,
  ) {
    this.ray = new RAPIER.Ray(camera.position, this.direction);
    this.snapMarkers.count = 0;
    this.snapMarkers.visible = false;
    this.snapMarkers.frustumCulled = false;
    this.snapMarkers.renderOrder = 11;
    world.renderer.group.add(this.snapMarkers);
    this.hud = new BuildingHUD(
      service,
      (i) => {
        this.index = i;
        this.rotation = 0;
        this.demolishing = false;
        this.nextQuery = 0;
        this.setMenu(false);
        this.input.focusGame();
      },
      () => {
        this.demolishing = !this.demolishing;
        this.nextQuery = 0;
        this.input.focusGame();
      },
      () => {
        this.close();
      },
      () => this.confirmDemolition(),
      () => this.cancelConfirmation(),
      {
        menu: (open, escape) => {
          if (escape) this.input.externalEscapeHeld();
          this.setMenu(open);
        },
        rotate: () => {
          this.rotate();
          this.input.focusGame();
        },
        height: (delta) => {
          this.adjustHeight(delta);
          this.input.focusGame();
        },
      },
    );
  }
  rotate(): void {
    this.rotation++;
    this.nextQuery = 0;
  }
  adjustHeight(direction: number): void {
    if (!this.definition.foundation) return;
    if (this.candidate?.snap) {
      this.onMessage(
        "Snapped foundations match their neighbour. Aim at ground to set a new height.",
      );
      return;
    }
    this.foundationLift =
      Math.round(
        THREE.MathUtils.clamp(
          this.foundationLift + Math.sign(direction) * 0.1,
          0,
          3,
        ) * 10,
      ) / 10;
    this.nextQuery = 0;
  }
  get definition() {
    return buildingRegistry.buildable()[this.index];
  }
  enter(type?: BuildingType): void {
    if (this.player.mounted) return;
    if (type) {
      const index = buildingRegistry
        .buildable()
        .findIndex((d) => d.id === type);
      if (index >= 0) this.index = index;
    }
    this.active = true;
    this.demolishing = false;
    this.rotation = 0;
    this.nextQuery = 0;
    this.hud.show(true);
    this.input.clear();
    this.setMenu(true);
  }
  toggleMenu(): void {
    this.setMenu(!this.hud.menuOpen);
  }
  setMenu(open: boolean, resume = true): void {
    if (!this.active || this.hud.confirmationOpen || this.hud.menuOpen === open)
      return;
    if (open) {
      this.input.release();
      this.input.suspended = true;
      this.input.externalOverlay = true;
      this.player.stopMovement();
      this.world.renderer.hideGhost();
      this.snapMarkers.visible = false;
      this.hud.update(
        this.index,
        this.definition,
        this.status,
        this.demolishing,
      );
    }
    this.hud.setMenu(open);
    if (!open) {
      this.input.externalOverlay = false;
      this.input.suspended = false;
      this.input.clear();
      this.nextQuery = 0;
      if (resume) this.input.resumeAfterOverlay();
    }
  }
  close(): void {
    if (!this.active) return;
    this.exit();
    this.input.resumeAfterOverlay();
  }
  exit(): void {
    this.setMenu(false, false);
    this.active = false;
    this.snapMarkers.visible = false;
    this.candidate = null;
    this.targetId = null;
    this.world.renderer.hideGhost();
    this.hud.show(false);
    if (this.hud.confirmationOpen) {
      this.hud.hideConfirmation();
      this.input.suspended = false;
    }
    this.confirmId = null;
    this.input.clear();
  }
  escape(): boolean {
    if (!this.active) return false;
    if (this.hud.menuOpen) this.setMenu(false);
    else if (this.hud.confirmationOpen) this.cancelConfirmation();
    else this.exit();
    return true;
  }
  private terrainSamples(p: BuildingPlacement): {
    height: number;
    normalY: number;
    waterLevel?: number;
  }[] {
    const d = buildingRegistry.get(p.type)!,
      samples: {
        height: number;
        normalY: number;
        waterLevel?: number;
      }[] = [];
    for (const [x, z] of [
      [0, 0],
      ...d.footprint.map((v) => [v[0] * 0.98, v[1] * 0.98]),
    ]) {
      const point = worldPoint([x, 0, z], p.position, p.yaw);
      if (!this.terrain.hasSupport(point[0], point[2], 0.1)) return [];
      // Stay below cave ceilings and upper floors when probing the chosen ground surface.
      const from = p.position[1] + 2,
        hit = this.world.physics.physics.ground(point[0], point[2], from);
      if (!hit) return [];
      samples.push({
        height: from - hit.timeOfImpact,
        normalY: hit.normal.y,
        waterLevel: this.seaLevel(point[0], point[2]),
      });
    }
    return samples;
  }
  validate(p: BuildingPlacement): PlacementResult {
    const distance = Math.hypot(
      p.position[0] - this.camera.position.x,
      p.position[1] - this.camera.position.y,
      p.position[2] - this.camera.position.z,
    );
    if (distance > 7.6)
      return { ok: false, error: "Outside the 6 m placement reach (anchor)." };
    const extra = this.additionalValidation(p);
    if (!extra.ok) return extra;
    const d = buildingRegistry.get(p.type)!;
    if (d.vehicle) {
      const vehicle = this.service.vehiclePlacement?.validate(p);
      if (!vehicle?.ok)
        return (
          vehicle ?? { ok: false, error: "Vehicle placement unavailable." }
        );
      const collision = this.world.physics.validate(p, this.player.collider);
      return collision.ok ? this.service.checkCost(p.type) : collision;
    }
    if (d.foundation || p.grounded) {
      const samples = this.terrainSamples(p);
      if (
        samples.some(
          (s) =>
            s.height <
            (s.waterLevel ?? this.seaLevel(p.position[0], p.position[2])) +
              0.05,
        )
      )
        return { ok: false, error: "Build on dry ground." };
      const terrain = terrainPlacementCheck(p, samples);
      if (!terrain.ok) return terrain;
    }
    if (d.itemId && !p.grounded) {
      const parent = this.service.get(p.supportIds[0]);
      if (
        !parent ||
        Math.abs(p.position[1] - parent.position[1]) > 0.08 ||
        d.footprint.some(
          (v) =>
            !pointInsideDeck(
              worldPoint([v[0], 0, v[1]], p.position, p.yaw),
              parent,
            ),
        )
      )
        return {
          ok: false,
          error: "The entire item must fit on a foundation or floor.",
        };
    }
    const support = this.service.validateSupport(p);
    if (!support.ok) return support;
    const collision = this.world.physics.validate(p, this.player.collider);
    if (!collision.ok) return collision;
    if (!this.service.canEdit())
      return {
        ok: false,
        error: "Local save failed. Retry Save progress now.",
      };
    return this.service.checkCost(p.type);
  }
  private query(): void {
    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(this.direction);
    const physics = this.world.physics.physics;
    const hit = physics.world.castRayAndGetNormal(
      this.ray,
      6,
      true,
      undefined,
      PLAYER_QUERY,
      this.player.collider,
    );
    const hitOwner = hit
      ? this.world.physics.colliderOwners.get(hit.collider.handle)
      : undefined;
    if (this.demolishing) {
      this.candidate = null;
      this.targetId = hitOwner ?? null;
      const key = `${this.targetId}:${this.service.revision}:${this.service.inventory.revision}`;
      if (key !== this.demoKey) {
        this.demoKey = key;
        this.demoPlan = this.targetId
          ? this.service.demolitionPreview(this.targetId)
          : { ok: false, error: "Aim at a placed building within 6 m." };
      }
      this.status = this.demoPlan;
      return;
    }
    this.targetId = null;
    const definition = this.definition;
    if (
      definition.vehicle &&
      vehicleRegistry.get(definition.vehicle)?.type === "WATER"
    ) {
      const sample = this.camera.position
        .clone()
        .addScaledVector(this.direction, 4);
      const level = this.seaLevel(sample.x, sample.z);
      const along = (level - this.camera.position.y) / this.direction.y;
      if (Number.isFinite(along) && along > 0.2 && along <= 6)
        sample
          .copy(this.camera.position)
          .addScaledVector(this.direction, along);
      sample.y = this.seaLevel(sample.x, sample.z);
      this.candidate = {
        type: definition.id,
        position: sample.toArray() as Vec3,
        yaw: (this.rotation * Math.PI) / 2,
        grounded: true,
        supportIds: [],
      };
      this.status = this.validate(this.candidate);
      return;
    }
    let best: {
      placement: BuildingPlacement;
      score: number;
      key: string;
    } | null = null;
    for (const parent of this.service.nearby(
      this.camera.position.x,
      this.camera.position.z,
      10,
    )) {
      if (
        Math.abs(parent.position[0] - this.camera.position.x) > 9 ||
        Math.abs(parent.position[2] - this.camera.position.z) > 9 ||
        Math.abs(parent.position[1] - this.camera.position.y) > 9
      )
        continue;
      if (!this.service.isSupported(parent.id)) continue;
      for (const socket of buildingRegistry.get(parent.type)!.sockets) {
        if (!definition.connectors.some((c) => c.target === socket.type))
          continue;
        const target = socketWorld(parent, socket.id)!;
        const x = target.position[0] - this.camera.position.x,
          y = target.position[1] - this.camera.position.y,
          z = target.position[2] - this.camera.position.z,
          along =
            x * this.direction.x + y * this.direction.y + z * this.direction.z;
        if (along < 0.2 || along > 6) continue;
        const perpendicular = Math.max(
          0,
          x * x + y * y + z * z - along * along,
        );
        const wallTarget =
          (parent.type === "wall" || parent.type === "doorway") &&
          (definition.id === "wall" || definition.id === "doorway");
        const capture = wallTarget && hitOwner === parent.id ? 1.6 : 0.85;
        if (perpendicular > capture * capture) continue;
        if (hit && hitOwner !== parent.id && hit.timeOfImpact + 0.25 < along)
          continue;
        const placement = snapPlacement(
          definition,
          parent,
          socket.id,
          this.rotation,
        );
        if (!placement) continue;
        const score = perpendicular + along * 0.002,
          key = `${parent.id}/${socket.id}`;
        if (
          !best ||
          score < best.score - 1e-8 ||
          (Math.abs(score - best.score) < 1e-8 && key < best.key)
        )
          best = { placement, score, key };
      }
    }
    if (best) {
      const p = best.placement;
      if (definition.foundation) {
        const check = terrainPlacementCheck(p, this.terrainSamples(p));
        p.grounded = check.ok;
      }
      this.candidate = p;
      this.status = this.validate(p);
      return;
    }
    const point = hit
      ? new THREE.Vector3(
          this.camera.position.x,
          this.camera.position.y,
          this.camera.position.z,
        ).addScaledVector(this.direction, hit.timeOfImpact)
      : this.camera.position.clone().addScaledVector(this.direction, 4);
    const p: BuildingPlacement = {
      type: definition.id,
      position: point.toArray() as Vec3,
      yaw: (this.rotation * Math.PI) / 2,
      grounded: false,
      supportIds: [],
    };
    this.candidate = p;
    if (!hit) {
      this.status = {
        ok: false,
        error: "Aim at terrain or a snap point within 6 m.",
      };
      return;
    }
    if (!definition.terrain) {
      this.status = {
        ok: false,
        error: "Aim at a compatible structural snap point.",
      };
      return;
    }
    if (hit.normal.y < 0.92) {
      this.status = { ok: false, error: "This surface is too steep." };
      return;
    }
    const parent = hitOwner ? this.service.get(hitOwner) : undefined;
    if (
      parent &&
      definition.itemId &&
      ["foundation", "triangle-foundation", "floor", "triangle-floor"].includes(
        parent.type,
      )
    ) {
      p.supportIds = [parent.id];
      p.position[1] = parent.position[1];
    } else if (
      ((hit.collider.collisionGroups() >>> 16) & Layers.terrain) !==
      0
    ) {
      p.grounded = true;
      const samples = this.terrainSamples(p);
      if (samples.length)
        p.position[1] =
          Math.max(...samples.map((s) => s.height)) +
          (definition.foundation ? 0.18 + this.foundationLift : 0.01);
    } else {
      this.status = {
        ok: false,
        error: "Aim at solid terrain or a supported deck.",
      };
      return;
    }
    this.status = this.validate(p);
  }
  update(now: number, dt: number): void {
    this.snapMarkers.visible =
      this.active && this.showSnapPoints && import.meta.env.DEV;
    if (this.debugRevision !== this.service.revision) {
      this.debugRevision = this.service.revision;
      this.hud.setDebugData("world", JSON.stringify(this.service.snapshot()));
      this.hud.setDebug(
        `${this.service.pieces.size} saved structures · ${this.world.physics.active.size} physical`,
      );
    }
    if (!this.active) {
      this.world.renderer.hideGhost();
      return;
    }
    if (this.hud.menuOpen) {
      this.snapMarkers.visible = false;
      this.world.renderer.hideGhost();
      return;
    }
    if (this.hud.confirmationOpen) return;
    if (this.input.consume("KeyR")) {
      this.rotate();
    }
    if (
      this.input.consume("PageUp") ||
      this.input.consume("Equal") ||
      this.input.consume("NumpadAdd")
    )
      this.adjustHeight(1);
    if (
      this.input.consume("PageDown") ||
      this.input.consume("Minus") ||
      this.input.consume("NumpadSubtract")
    )
      this.adjustHeight(-1);
    if (this.input.consume("KeyV")) {
      this.demolishing = !this.demolishing;
      this.nextQuery = 0;
    }
    const wheel = this.input.consumeWheel();
    if (
      wheel &&
      this.definition.foundation &&
      (this.input.down("ShiftLeft") || this.input.down("ShiftRight"))
    ) {
      this.adjustHeight(-wheel);
    } else if (wheel) {
      const count = buildingRegistry.buildable().length;
      this.index = (this.index + (wheel > 0 ? 1 : -1) + count) % count;
      this.rotation = 0;
      this.demolishing = false;
      this.nextQuery = 0;
    }
    if (now >= this.nextQuery) {
      if (this.snapMarkers.visible) {
        let count = 0;
        for (const p of this.service.nearby(
          this.camera.position.x,
          this.camera.position.z,
          10,
        ))
          for (const socket of buildingRegistry.get(p.type)!.sockets) {
            if (count >= 256) break;
            const target = socketWorld(p, socket.id)!;
            this.markerMatrix.makeTranslation(...target.position);
            this.snapMarkers.setMatrixAt(count++, this.markerMatrix);
          }
        this.snapMarkers.count = count;
        this.snapMarkers.instanceMatrix.needsUpdate = true;
      }
      this.query();
      this.nextQuery = now + 0.05;
      const target = this.targetId
        ? this.service.get(this.targetId)
        : undefined;
      this.hud.update(
        this.index,
        this.definition,
        this.status,
        this.demolishing,
        target ? buildingRegistry.get(target.type)!.name : "",
        target
          ? `${target.health} / ${buildingRegistry.get(target.type)!.health} durability`
          : "",
        this.candidate?.snap?.parentId ?? "",
        this.candidate?.yaw ?? (this.rotation * Math.PI) / 2,
        this.foundationLift,
        this.candidate?.snap?.childSocket === "top-landing",
      );
      this.hud.setDebug(
        `${this.service.pieces.size} saved structures · ${this.world.physics.active.size} physical\n${this.status.error ?? "Ready"}`,
      );
      this.hud.setDebugData(
        "state",
        JSON.stringify({
          active: this.active,
          demolishing: this.demolishing,
          selected: this.definition.id,
          rotation: this.rotation,
          foundationLift: this.foundationLift,
          valid: this.status.ok,
          reason: this.status.error ?? null,
          candidate: this.candidate,
          target: this.targetId,
          count: this.service.pieces.size,
          physical: this.world.physics.active.size,
        }),
      );
    }
    if (this.demolishing) {
      const target = this.targetId
        ? this.service.get(this.targetId)
        : undefined;
      if (target) this.world.renderer.ghostAt(target, false, dt, true);
      else this.world.renderer.hideGhost();
    } else if (this.candidate)
      this.world.renderer.ghostAt(
        this.candidate,
        this.status.ok,
        dt,
        Boolean(this.candidate.snap),
      );
    if (this.input.consume("Mouse0")) {
      this.query();
      if (this.demolishing) {
        if (this.targetId) {
          this.confirmId = this.targetId;
          this.input.release();
          this.input.suspended = true;
          this.player.stopMovement();
          this.hud.showConfirmation(this.targetId);
        }
        return;
      }
      if (!this.candidate || !this.status.ok) {
        this.onMessage(this.status.error ?? "Cannot place here.");
        return;
      }
      const p = this.candidate,
        result = this.service.place(p, () => this.validate(p));
      this.onMessage(
        result.ok
          ? `${this.definition.name} placed.`
          : (result.error ?? "Placement failed."),
      );
      this.nextQuery = 0;
    }
  }
  private cancelConfirmation(): void {
    this.confirmId = null;
    this.hud.hideConfirmation();
    this.input.resumeAfterOverlay();
    this.nextQuery = 0;
  }
  private confirmDemolition(): void {
    if (!this.confirmId) return;
    const result = this.service.demolish(this.confirmId, true);
    if (!result.ok) {
      this.hud.error(result.error ?? "Cannot demolish.");
      return;
    }
    this.onMessage(
      `Demolished structure. ${Math.max(0, (result.removed ?? 1) - 1)} dependent pieces collapsed.`,
    );
    this.cancelConfirmation();
  }
  dispose(): void {
    this.exit();
    this.hud.dispose();
    this.snapMarkers.removeFromParent();
    this.snapMarkers.dispose();
    this.snapGeometry.dispose();
    this.snapMaterial.dispose();
  }
}
