import { Color, Fog, type ColorRepresentation, type Scene } from "three/webgpu";
/** Three's node cache includes fog identity. Keep one object for surface, caves,
 * underwater and disabled fog; transitions change uniforms, never shader graphs. */
export class SceneFog {
  readonly value = new Fog("#dbe6dd", 20, 1000);
  private waterColor = new Color("#164657");
  constructor(scene: Scene) {
    scene.fog = this.value;
  }
  surface(color: ColorRepresentation, near: number, far: number): void {
    this.value.color.set(color);
    this.value.near = near;
    this.value.far = far;
  }
  disable(): void {
    this.value.near = 1e8;
    this.value.far = 2e8;
  }
  underwater(clarity: number): void {
    this.value.color.copy(this.waterColor);
    this.value.near = 0.4;
    this.value.far = clarity;
  }
}
