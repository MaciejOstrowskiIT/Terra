import * as THREE from "three/webgpu";
import RAPIER from "@dimforge/rapier3d-compat";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { PlayerController } from "../player/PlayerController";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import { PLAYER_QUERY } from "../physics/PhysicsWorld";
import type { InputManager } from "../core/InputManager";
import type {
  WaterVolumeSystem,
  WaterSample,
} from "../water/WaterVolumeSystem";
import { FishingService } from "./FishingService.ts";
import { rodRegistry } from "./FishingRegistry.ts";
import { profiler } from "../profiling/PerformanceProfiler";
import type { Vec3 } from "../building/BuildingRegistry";
export function castFishing(
  origin: Vec3,
  direction: Vec3,
  range: number,
  query: (x: number, y: number, z: number) => WaterSample,
  solid: (a: Vec3, b: Vec3) => number,
): { point: Vec3; water: WaterSample } | null {
  let previous = origin;
  const horizontal = Math.hypot(direction[0], direction[2]);
  if (horizontal < 0.01) return null;
  for (let i = 1; i <= 48; i++) {
    const d = (range * i) / 48,
      p: Vec3 = [
        origin[0] + (direction[0] / horizontal) * d,
        origin[1] + direction[1] * d - 0.025 * d * d,
        origin[2] + (direction[2] / horizontal) * d,
      ],
      s = query(...p),
      length = Math.hypot(
        p[0] - previous[0],
        p[1] - previous[1],
        p[2] - previous[2],
      ),
      hit = solid(previous, p);
    if (s.isInside) {
      let lo = 0,
        hi = 1,
        landing = s;
      for (let j = 0; j < 9; j++) {
        const t = (lo + hi) / 2,
          q = query(
            previous[0] + (p[0] - previous[0]) * t,
            previous[1] + (p[1] - previous[1]) * t,
            previous[2] + (p[2] - previous[2]) * t,
          );
        if (q.isInside) {
          hi = t;
          landing = q;
        } else lo = t;
      }
      if (hit < hi * length || landing.depth < 0.25) return null;
      return {
        point: [
          previous[0] + (p[0] - previous[0]) * hi,
          landing.surfaceHeight,
          previous[2] + (p[2] - previous[2]) * hi,
        ],
        water: landing,
      };
    }
    if (hit <= length) return null;
    previous = p;
  }
  return null;
}
export class FishingWorld {
  rodTip?: THREE.Vector3;
  readonly service: FishingService;
  readonly hud = document.createElement("div");
  private held = false;
  private rodUid = "";
  private point = new THREE.Vector3();
  private origin = new THREE.Vector3();
  private direction = new THREE.Vector3();
  private chargeOrigin = new THREE.Vector3();
  private lineGeometry = new THREE.BufferGeometry();
  private positions = new Float32Array(17 * 3);
  private lineMaterial = new THREE.LineBasicNodeMaterial({ color: "#dddbc1" });
  private line: THREE.Line;
  private bobberGeometry = new THREE.SphereGeometry(0.075, 7, 5);
  private bobberMaterial = new THREE.MeshStandardNodeMaterial({
    color: "#e6a25a",
    roughness: 0.4,
  });
  private bobber: THREE.Mesh;
  private rippleGeometry = new THREE.RingGeometry(0.22, 0.26, 24);
  private rippleMaterial = new THREE.MeshBasicNodeMaterial({
    color: "#d5ece3",
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private ripple: THREE.Mesh;
  private selected = false;
  private since = 0;
  constructor(
    private store: WorldMutationStore,
    private water: WaterVolumeSystem,
    private player: PlayerController,
    private physics: PhysicsWorld,
    private camera: THREE.Camera,
    private input: InputManager,
    scene: THREE.Scene,
    private environment: () => {
      temperature: number;
      hour: number;
      rain: number;
    },
  ) {
    this.service = new FishingService(
      store.inventory,
      () => store.water,
      () => store.seed,
    );
    this.service.onChange = () => store.survival.onChange(true);
    this.hud.id = "fishing-status";
    this.hud.setAttribute("role", "status");
    document.body.append(this.hud);
    this.lineGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.positions, 3).setUsage(
        THREE.DynamicDrawUsage,
      ),
    );
    this.line = new THREE.Line(this.lineGeometry, this.lineMaterial);
    this.line.frustumCulled = false;
    this.bobber = new THREE.Mesh(this.bobberGeometry, this.bobberMaterial);
    this.ripple = new THREE.Mesh(this.rippleGeometry, this.rippleMaterial);
    this.ripple.rotation.x = -Math.PI / 2;
    scene.add(this.line, this.bobber, this.ripple);
    this.hide();
  }
  get equipped(): boolean {
    return this.selected;
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
  ): Promise<void> {
    try {
      for (const mesh of [this.line, this.bobber, this.ripple]) {
        mesh.visible = true;
        await renderer.compileAsync(mesh, this.camera, scene);
      }
    } finally {
      this.hide();
    }
  }
  private hide(): void {
    this.line.visible = this.bobber.visible = this.ripple.visible = false;
  }
  fixedStep(dt: number, enabled: boolean): void {
    const item = this.store.inventory.get(30 + this.store.selectedSlot),
      rod = item && rodRegistry.all().find((r) => r.itemId === item.itemId);
    this.selected = Boolean(rod);
    if (
      !enabled ||
      !item ||
      !rod ||
      this.player.ladder.active ||
      this.player.swimming.active
    ) {
      const keepCatch =
        this.service.phase === "reward" &&
        item?.uid === this.rodUid &&
        Boolean(rod) &&
        !this.store.survival.dead;
      if (!keepCatch && this.service.phase !== "idle") this.service.cancel();
      this.held = false;
      this.hide();
      return;
    }
    if (this.rodUid !== item.uid) {
      this.service.cancel("Hold LMB to cast · bait may be lost on bites; line on snaps");
      this.rodUid = item.uid;
      this.held = false;
      this.hide();
    }
    const held = this.input.down("Mouse0");
    if (held && !this.held && this.service.phase === "idle")
      this.service.start(item.itemId, item.uid);
    if (!held && this.held && this.service.phase === "charging") {
      this.camera.getWorldDirection(this.direction);
      const o = this.camera.position,
        dir = this.direction;
      const result = castFishing(
        [o.x, o.y, o.z],
        [dir.x, dir.y, dir.z],
        this.service.range,
        (x, y, z) => this.water.query(x, y, z),
        (a, b) => {
          const dx = b[0] - a[0],
            dy = b[1] - a[1],
            dz = b[2] - a[2],
            len = Math.hypot(dx, dy, dz);
          return (
            this.physics.world.castRay(
              new RAPIER.Ray(
                { x: a[0], y: a[1], z: a[2] },
                { x: dx / len, y: dy / len, z: dz / len },
              ),
              len,
              true,
              undefined,
              PLAYER_QUERY,
              this.player.collider,
              this.player.body,
            )?.timeOfImpact ?? Infinity
          );
        },
      );
      if (
        result &&
        this.service.cast({ ...this.environment(), water: result.water })
      ) {
        this.point.set(...result.point);
        this.chargeOrigin.copy(o);
        this.origin.copy(this.player.position);
        this.since = 0;
      } else if (!result)
        this.service.cancel(
          "Cast into visible water within range; solid walls block the line.",
        );
    }
    this.held = held;
    this.service.step(dt, held);
    this.since += dt;
    const phase = this.service.phase;
    if (!["idle", "charging", "reward"].includes(phase)) {
      const s = this.water.query(
        this.point.x,
        this.point.y - 0.1,
        this.point.z,
      );
      if (this.player.position.distanceTo(this.origin) > 4 || !s.isInside) {
        this.service.cancel(
          "Fishing canceled: moved too far or bobber left water.",
        );
      }
    }
    profiler.setCounter(
      "water.fishingActive",
      this.service.phase === "idle" ? 0 : 1,
    );
  }
  render(time: number, visible: boolean): void {
    const s = this.service,
      active = !["idle", "charging", "reward"].includes(s.phase) && visible;
    this.line.visible = this.bobber.visible = this.ripple.visible = active;
    this.hud.hidden = !this.selected || !visible;
    const label = `FISHING · ${s.message || "Hold LMB to charge; release to cast"}${s.phase === "charging" ? ` · Cast ${Math.round(s.charge * 100)}%` : s.phase === "reeling" ? ` · Catch ${Math.round(s.progress * 100)}% · Tension ${Math.round(s.tension * 100)}%` : ""}`;
    if (this.hud.textContent !== label) this.hud.textContent = label;
    this.hud.classList.toggle("high-tension", s.tension > 0.75);
    if (!active) return;
    const end = this.point,
      bobY =
        end.y +
        0.04 +
        Math.sin(time * 3) * 0.025 -
        (s.phase === "bite" ? 0.14 : 0),
      flight = s.phase === "flying" ? Math.min(1, this.since / 0.65) : 1;
    this.bobber.position.lerpVectors(this.chargeOrigin, end, flight);
    this.bobber.position.y =
      flight < 1
        ? this.bobber.position.y + Math.sin(flight * Math.PI) * 1.5
        : bobY;
    this.ripple.position.set(end.x, end.y + 0.025, end.z);
    this.ripple.scale.setScalar(
      1 + (time % 1.5) * (s.phase === "bite" ? 2 : 1),
    );
    this.rippleMaterial.opacity = (1 - (time % 1.5) / 1.5) * 0.5;
    this.camera.getWorldDirection(this.direction);
    const start = this.rodTip ?? this.camera.position;
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      this.positions.set(
        [
          start.x + (this.bobber.position.x - start.x) * t,
          start.y +
            (this.bobber.position.y - start.y) * t -
            Math.sin(t * Math.PI) * 0.25,
          start.z + (this.bobber.position.z - start.z) * t,
        ],
        i * 3,
      );
    }
    this.lineGeometry.getAttribute("position").needsUpdate = true;
  }
  dispose(): void {
    this.service.cancel();
    this.hud.remove();
    for (const mesh of [this.line, this.bobber, this.ripple])
      mesh.removeFromParent();
    this.lineGeometry.dispose();
    this.bobberGeometry.dispose();
    this.rippleGeometry.dispose();
    this.lineMaterial.dispose();
    this.bobberMaterial.dispose();
    this.rippleMaterial.dispose();
  }
}
