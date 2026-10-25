import { Euler, PerspectiveCamera, Vector3 } from "three/webgpu";
import type { InputManager } from "../core/InputManager";
import type { PlayerController } from "./PlayerController";
import { clamp } from "../utils/MathUtils";

export class FirstPersonCameraController {
  sensitivity = 0.0017;
  smoothing = 28;
  yaw = 0;
  private shakeTime = 0;
  private shakeStrength = 0;
  private shakePhase = 0;
  shake(duration: number, strength: number): void {
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeStrength = Math.max(this.shakeStrength, strength);
  }
  clearShake(): void {
    this.shakeTime = 0;
    this.shakeStrength = 0;
  }
  private pitch = 0;
  get viewPitch(): number {
    return this.pitch;
  }
  private targetYaw = 0;
  private targetPitch = 0;
  private eyeHeight = 1.62;
  private euler = new Euler(0, 0, 0, "YXZ");
  private interpolated = new Vector3();
  private mountedId: string | null = null;
  private boarding = 0;
  constructor(
    private camera: PerspectiveCamera,
    private input: InputManager,
  ) {
    this.syncAngles();
  }
  syncAngles(): void {
    this.euler.setFromQuaternion(this.camera.quaternion);
    this.yaw = this.targetYaw = this.euler.y;
    this.pitch = this.targetPitch = this.euler.x;
  }
  look(dt: number): void {
    const mouse = this.input.consumeLook();
    this.targetYaw -= mouse.x * this.sensitivity;
    this.targetPitch = clamp(
      this.targetPitch - mouse.y * this.sensitivity,
      -Math.PI / 2 + 0.02,
      Math.PI / 2 - 0.02,
    );
    const blend = 1 - Math.exp(-this.smoothing * dt);
    this.yaw += (this.targetYaw - this.yaw) * blend;
    this.pitch += (this.targetPitch - this.pitch) * blend;
    this.shakePhase += dt;
    this.shakeTime = Math.max(0, this.shakeTime - dt);
    if (!this.shakeTime) this.shakeStrength = 0;
    const shake = this.shakeStrength * Math.min(1, this.shakeTime / 0.2);
    this.camera.quaternion.setFromEuler(
      this.euler.set(
        this.pitch + Math.sin(this.shakePhase * 93) * shake,
        this.yaw + Math.sin(this.shakePhase * 71) * shake,
        0,
      ),
    );
  }
  follow(
    player: PlayerController,
    alpha: number,
    dt: number,
    immediate = false,
  ): void {
    const mountedId = player.mounted?.id ?? null;
    if (mountedId !== this.mountedId) { this.mountedId = mountedId; this.boarding = 0.3; }
    this.boarding = immediate ? 0 : Math.max(0, this.boarding - dt);
    const desiredEye = player.crouching ? 0.94 : 1.62;
    this.eyeHeight = immediate
      ? desiredEye
      : this.eyeHeight +
        (desiredEye - this.eyeHeight) * (1 - Math.exp(-14 * dt));
    this.interpolated.lerpVectors(
      player.previousPosition,
      player.position,
      alpha,
    );
    this.interpolated.y += this.eyeHeight - player.height / 2;
    if (this.boarding > 0) this.camera.position.lerp(this.interpolated, 1 - Math.exp(-16 * dt));
    else this.camera.position.copy(this.interpolated);
  }
}
