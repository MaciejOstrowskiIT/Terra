import * as THREE from "three/webgpu";
import {
  attribute,
  cameraPosition,
  color,
  float,
  mix,
  positionLocal,
  positionWorld,
  sin,
  uniform,
  vec3,
} from "three/tsl";
import { terrainMaterial } from "./SurfaceMaterials";
import { vegetationWeather, weatherUniforms } from "../weather/WeatherUniforms";
import { GRASS_STUDY, grassStudySamples, meadowColor } from "./GrassStudyData";
import type { VegetationModel } from "./VegetationModels";

/** Bounded visual-only study. No resources, colliders, AI or persistent mutations. */
export class GrassStudyRenderer {
  readonly group = new THREE.Group();
  readonly generatedMs: number;
  readonly ground: THREE.Mesh;
  readonly grass: THREE.InstancedMesh;
  readonly flowers: THREE.InstancedMesh;
  readonly before: THREE.InstancedMesh;
  readonly distance = uniform(55);
  readonly wind = uniform(0.6);
  mode: "before" | "after" = "after";
  density = 1;
  private readonly started = performance.now();
  private readonly samples = grassStudySamples();
  private readonly matrix = new THREE.Matrix4();
  private readonly rotation = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly tint = new THREE.Color();
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly flowerMaterial: THREE.MeshStandardNodeMaterial;
  private readonly beforeMaterial: THREE.Material;
  constructor(
    scene: THREE.Scene,
    readonly y: number,
    baseline: VegetationModel,
  ) {
    this.group.name = "blankgrass-study";
    const groundGeometry = new THREE.PlaneGeometry(
      GRASS_STUDY.size,
      GRASS_STUDY.size,
      80,
      80,
    );
    groundGeometry.rotateX(-Math.PI / 2);
    groundGeometry.translate(GRASS_STUDY.x, y + 0.012, GRASS_STUDY.z);
    const pos = groundGeometry.getAttribute("position"),
      colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++)
      colors.set(meadowColor(pos.getX(i), pos.getZ(i)), i * 3);
    groundGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.ground = new THREE.Mesh(groundGeometry, terrainMaterial());
    this.ground.receiveShadow = true;
    this.geometry = grassBladeGeometry();
    this.material = new THREE.MeshStandardNodeMaterial({
      color: "#ffffff",
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    this.material.forceSinglePass = true;
    vegetationWeather(this.material);
    const h = positionLocal.y.max(0),
      phase = positionWorld.x
        .mul(0.7)
        .add(positionWorld.z.mul(0.35))
        .add(weatherUniforms.clock.mul(1.8));
    const fade = cameraPosition.xz
      .sub(positionWorld.xz)
      .length()
      .smoothstep(this.distance.mul(0.72), this.distance)
      .oneMinus();
    const bend = sin(phase).mul(h.mul(h)).mul(this.wind).mul(0.18);
    this.material.positionNode = vec3(
      positionLocal.x.add(bend),
      positionLocal.y,
      positionLocal.z.add(bend.mul(0.35)),
    ).mul(fade);
    const bladeColor = attribute("color", "vec3").mul(
      mix(color("#355d1d"), color("#8aae48"), h.div(0.8).clamp(0, 1)),
    );
    this.material.colorNode = bladeColor;
    // Small constant lift approximates light transmission without an extra render pass.
    this.material.emissiveNode = bladeColor
      .mul(0.035)
      .mul(weatherUniforms.daylight);
    this.grass = new THREE.InstancedMesh(
      this.geometry,
      this.material,
      this.samples.length,
    );
    const flowerGeometry = new THREE.IcosahedronGeometry(0.065, 0)
      .scale(1, 0.5, 1)
      .translate(0, 0.57, 0);
    this.flowerMaterial = new THREE.MeshStandardNodeMaterial({
      color: "#c4a6e4",
      roughness: 1,
    });
    this.flowers = new THREE.InstancedMesh(
      flowerGeometry,
      this.flowerMaterial,
      this.samples.length,
    );
    this.beforeMaterial = baseline.material.clone();
    this.before = new THREE.InstancedMesh(
      baseline.geometry,
      this.beforeMaterial,
      32,
    );
    this.before.count = 32;
    for (let i = 0; i < 32; i++) {
      const s = this.samples[i * 13];
      this.setMatrix(s.x, s.z, s.scale, s.yaw);
      this.before.setMatrixAt(i, this.matrix);
      this.before.setColorAt(i, baseline.color);
    }
    this.before.instanceMatrix.needsUpdate = true;
    this.before.computeBoundingSphere();
    this.update();
    this.group.add(this.ground, this.grass, this.flowers, this.before);
    scene.add(this.group);
    this.setMode("after");
    this.generatedMs = performance.now() - this.started;
  }
  private setMatrix(x: number, z: number, size: number, yaw: number): void {
    this.p.set(x, this.y + 0.015, z);
    this.rotation.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
    this.scale.setScalar(size);
    this.matrix.compose(this.p, this.rotation, this.scale);
  }
  update(): void {
    const count = Math.min(
      this.samples.length,
      Math.floor((this.samples.length * this.density) / 2),
    );
    this.grass.count = count;
    this.flowers.count = 0;
    for (let i = 0; i < count; i++) {
      const s = this.samples[i];
      this.setMatrix(s.x, s.z, s.scale, s.yaw);
      this.grass.setMatrixAt(i, this.matrix);
      this.tint.setRGB(
        0.72 + s.tint * 0.28,
        0.8 + s.tint * 0.2,
        0.64 + s.tint * 0.28,
      );
      this.grass.setColorAt(i, this.tint);
      if (s.flower) this.flowers.setMatrixAt(this.flowers.count++, this.matrix);
    }
    this.grass.instanceMatrix.needsUpdate =
      this.flowers.instanceMatrix.needsUpdate = true;
    if (this.grass.instanceColor) this.grass.instanceColor.needsUpdate = true;
    this.grass.computeBoundingSphere();
    this.flowers.computeBoundingSphere();
  }
  setMode(mode: "before" | "after"): void {
    this.mode = mode;
    this.ground.visible =
      this.grass.visible =
      this.flowers.visible =
        mode === "after";
    this.before.visible = mode === "before";
  }
  dispose(): void {
    this.group.removeFromParent();
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.flowers.geometry.dispose();
    this.flowerMaterial.dispose();
    this.beforeMaterial.dispose();
    this.grass.dispose();
    this.flowers.dispose();
    this.before.dispose();
    // Baseline geometry belongs to DetailResources, not this study.
  }
}

export function grassBladeGeometry(): THREE.BufferGeometry {
  const vertices: number[] = [],
    indices: number[] = [],
    colors: number[] = [];
  for (let blade = 0; blade < 7; blade++) {
    const angle = blade * 2.4,
      height = 0.42 + (blade % 4) * 0.12,
      width = 0.024 + (blade % 3) * 0.006;
    const x = Math.sin(angle) * 0.12,
      z = Math.cos(angle) * 0.12,
      start = vertices.length / 3;
    for (let segment = 0; segment < 3; segment++) {
      const t = segment / 3,
        bend = t * t * 0.23;
      for (const side of [-1, 1]) {
        vertices.push(
          x + Math.sin(angle) * bend + Math.cos(angle) * side * width * (1 - t),
          height * t,
          z + Math.cos(angle) * bend - Math.sin(angle) * side * width * (1 - t),
        );
        colors.push(0.8 + t * 0.2, 0.8 + t * 0.2, 0.8 + t * 0.2);
      }
    }
    vertices.push(
      x + Math.sin(angle) * 0.23,
      height,
      z + Math.cos(angle) * 0.23,
    );
    colors.push(1, 1, 1);
    indices.push(
      start,
      start + 2,
      start + 1,
      start + 1,
      start + 2,
      start + 3,
      start + 2,
      start + 4,
      start + 3,
      start + 3,
      start + 4,
      start + 5,
      start + 4,
      start + 6,
      start + 5,
    );
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
