import * as THREE from "three/webgpu";
import { waterSky } from "./WaterSurfaceDetail";
import {
  cameraPosition,
  mix,
  positionWorld,
  smoothstep,
  uniform,
} from "three/tsl";
export class Sky {
  private stormColor = new THREE.Color("#657b82");
  readonly horizon = new THREE.Color();
  private top = uniform(new THREE.Color());
  private bottom = uniform(this.horizon);
  private dayTop = new THREE.Color("#78aebf");
  private dayBottom = new THREE.Color("#dbe6dd");
  private nightTop = new THREE.Color("#111e39");
  private nightBottom = new THREE.Color("#44516a");
  private geometry = new THREE.SphereGeometry(12000, 24, 12);
  private material = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
  });
  private mesh: THREE.Mesh;
  private hemi = new THREE.HemisphereLight("#dfedf4", "#646b44", 1.6);
  private sun = new THREE.DirectionalLight("#fff1d1", 2.4);
  constructor(scene: THREE.Scene) {
    const elevation = positionWorld.sub(cameraPosition).normalize().y;
    this.material.colorNode = mix(
      this.bottom,
      this.top,
      smoothstep(-0.04, 0.65, elevation),
    );
    this.material.fog = false;
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.renderOrder = -1;
    scene.add(this.mesh, this.hemi, this.sun);
  }
  update(
    camera: THREE.Camera,
    hour = 9,
    weather: { cloud: number; flash: number } | null = null,
    underground = 0,
  ): void {
    this.mesh.position.copy(camera.position);
    const angle = ((hour - 6) / 24) * Math.PI * 2,
      elevation = Math.sin(angle),
      day = THREE.MathUtils.smoothstep(elevation, -0.12, 0.28);
    this.top.value.copy(this.nightTop).lerp(this.dayTop, day);
    this.horizon.copy(this.nightBottom).lerp(this.dayBottom, day);
    this.hemi.intensity = 0.38 + day * 1.22;
    this.sun.intensity = 0.08 + Math.max(0, elevation) * 2.32;
    this.sun.position.set(Math.cos(angle) * 700, elevation * 700, 350);
    this.sun.color.set(elevation < 0.25 ? "#ffcb98" : "#fff1d1");
    if (weather) {
      this.top.value.lerp(this.stormColor, weather.cloud * 0.48 * day);
      this.horizon.lerp(this.stormColor, weather.cloud * 0.3 * day);
      this.sun.intensity =
        this.sun.intensity * (1 - weather.cloud * 0.78) + weather.flash * 0.7;
      this.hemi.intensity =
        this.hemi.intensity * (1 - weather.cloud * 0.27) + weather.flash * 0.2;
    }
    this.sun.intensity *= 1 - underground;
    this.hemi.intensity *= 1 - underground * 0.99;
    waterSky.horizon.value.copy(this.horizon).multiplyScalar(1 - underground);
    waterSky.zenith.value.copy(this.top.value).multiplyScalar(1 - underground);
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.hemi.removeFromParent();
    this.sun.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
