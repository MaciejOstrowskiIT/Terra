import { Object3D, PerspectiveCamera, Vector3 } from "three/webgpu";
import { clamp } from "../utils/MathUtils";
import type { InputManager } from "./InputManager";

/** Original free-fly movement, sharing input and the single camera with survival. */
export class CameraController {
  speed = 48;
  acceleration = 7;
  private velocity = new Vector3();
  private direction = new Vector3();
  private forward = new Vector3();
  private right = new Vector3();
  constructor(
    readonly camera: PerspectiveCamera,
    private input: InputManager,
  ) {}
  get active(): boolean {
    return this.input.active;
  }
  update(dt: number): void {
    this.speed = clamp(
      this.speed * Math.exp(-this.input.consumeWheel() * 0.001),
      5,
      800,
    );
    this.camera.getWorldDirection(this.forward);
    this.forward.y = 0;
    this.forward.normalize();
    this.right.crossVectors(this.forward, Object3D.DEFAULT_UP).normalize();
    this.direction.set(0, 0, 0);
    if (this.active) {
      if (this.input.down("KeyW")) this.direction.add(this.forward);
      if (this.input.down("KeyS")) this.direction.sub(this.forward);
      if (this.input.down("KeyD")) this.direction.add(this.right);
      if (this.input.down("KeyA")) this.direction.sub(this.right);
      if (this.input.down("Space")) this.direction.y++;
      if (this.input.down("KeyC")) this.direction.y--;
    }
    this.direction
      .normalize()
      .multiplyScalar(this.speed * (this.input.down("ShiftLeft") ? 3 : 1));
    this.velocity.lerp(this.direction, 1 - Math.exp(-this.acceleration * dt));
    this.camera.position.addScaledVector(this.velocity, dt);
  }
  stop(): void {
    this.velocity.set(0, 0, 0);
  }
}
