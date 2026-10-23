import * as THREE from "three/webgpu";
import { freezeWorldTransforms } from "./StaticWorldTransforms";
import {
  attribute,
  cameraPosition,
  modelWorldMatrix,
  positionLocal,
  uniform,
  renderGroup,
  vec3,
  vec4,
} from "three/tsl";
import {
  FOREST_CROWNS,
  FOREST_CROWN_TRIANGLES,
  type ForestData,
} from "./DistantVegetationData";
import { ForestQuality } from "./ForestQuality";
import { forestGeometry } from "./ForestGeometry";
import { VegetationBatchPool } from "./VegetationBatchPool";
import { profileObject } from "../profiling/ProfileTags";
import { profiler } from "../profiling/PerformanceProfiler";
import type { WorldConfig } from "./types";

interface ForestPatch {
  mesh: THREE.InstancedMesh;
  bytes: number;
  count: number;
  x: number;
  z: number;
}
/** One opaque, static batch per terrain tile. No per-tree objects or frame transforms. */
export class DistantVegetation {
  enabled = true;
  adaptive = true;
  readonly quality = new ForestQuality();
  readonly stats = {
    patches: 0,
    clusters: 0,
    triangles: 0,
    quality: 1,
    updateMs: 0,
    attachMs: 0,
    bytes: 0,
    generationMs: 0,
  };
  readonly patches = new Map<string, ForestPatch>();
  readonly batches = new VegetationBatchPool(16, 16);
  readonly material = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
  private geometry = forestGeometry();
  private clock = uniform(0).setGroup(renderGroup);
  private density = uniform(1).setGroup(renderGroup);
  private reach = uniform(4096).setGroup(renderGroup);
  private nearEnd = uniform(256).setGroup(renderGroup);
  private last = 0;
  private nextScan = 0;
  private lastX = Infinity;
  private lastZ = Infinity;
  private radius = 0;
  private legacyCoverage: ReadonlySet<string> = new Set();
  constructor(
    private scene: THREE.Scene,
    private config: WorldConfig,
  ) {
    const anchor = attribute("forestAnchor", "vec3"),
      parameters = attribute("forestParameters", "vec3"),
      center = modelWorldMatrix.mul(vec4(anchor, 1)).xyz,
      distance = cameraPosition.xz.sub(center.xz).length(),
      near = distance.smoothstep(this.nearEnd.sub(90).max(24), this.nearEnd),
      range = distance.smoothstep(this.reach.mul(0.85), this.reach).oneMinus(),
      // MID: four crowns; FAR: two; HORIZON: one. Continuous vertex collapse, no geometry uploads.
      lodStart = parameters.y.mul(-800).add(2400),
      lod = parameters.y
        .lessThan(0.5)
        .select(1, distance.smoothstep(lodStart, lodStart.add(600)).oneMinus()),
      quality = parameters.x
        .smoothstep(this.density.sub(0.1), this.density)
        .oneMinus(),
      birth = this.clock.sub(parameters.z).div(0.65).clamp(0, 1),
      scale = near
        .mul(range)
        .mul(lod)
        .mul(quality)
        .mul(birth)
        .mul(attribute("forestCoverage", "float"));
    const breadth = distance.smoothstep(600, 1800).mul(1.5).add(1);
    // r180 emits positionNode before the instance matrix. Morph around the unit
    // model's origin, NOT the translated anchor (which would translate roots twice).
    this.material.positionNode = positionLocal
      .mul(vec3(breadth, 1, breadth))
      .mul(scale);
    // Opaque material participates in the existing sky lighting and scene fog. No shadow passes.
    this.material.name = "Opaque distant forest crowns";
  }
  attach(
    key: string,
    x: number,
    z: number,
    data: ForestData | undefined,
  ): void {
    if (!data?.clusters) return;
    const started = performance.now();
    const mesh = profileObject(
      this.batches.acquire(
        this.geometry,
        this.material,
        data.clusters * FOREST_CROWNS,
        () => {
          const geometry = this.geometry.clone();
          geometry.setAttribute(
            "forestAnchor",
            new THREE.InstancedBufferAttribute(new Float32Array(1024 * 3), 3),
          );
          geometry.setAttribute(
            "forestParameters",
            new THREE.InstancedBufferAttribute(new Float32Array(1024 * 3), 3),
          );
          geometry.setAttribute(
            "forestCoverage",
            new THREE.InstancedBufferAttribute(
              new Float32Array(1024).fill(1),
              1,
            ),
          );
          return geometry;
        },
      ),
      "Vegetation",
      "distant-forest",
      "Distant forest cluster batch",
    );
    const geometry = mesh.geometry;
    for (const [name, source] of [
      ["forestAnchor", data.anchors],
      ["forestParameters", data.parameters],
    ] as const) {
      const attribute = geometry.getAttribute(
        name,
      ) as THREE.InstancedBufferAttribute;
      attribute.array.set(source);
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, source.length);
      attribute.needsUpdate = true;
    }
    const parameters = geometry.getAttribute(
      "forestParameters",
    ) as THREE.InstancedBufferAttribute;
    for (let i = 0; i < mesh.count; i++) parameters.setZ(i, this.clock.value);
    const coverage = geometry.getAttribute(
      "forestCoverage",
    ) as THREE.InstancedBufferAttribute;
    coverage.array.fill(1);
    coverage.clearUpdateRanges();
    coverage.addUpdateRange(0, mesh.count);
    coverage.needsUpdate = true;
    mesh.instanceMatrix.array.set(data.matrices);
    mesh.instanceMatrix.addUpdateRange(0, data.matrices.length);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.array.set(data.colors);
    mesh.instanceColor!.addUpdateRange(0, data.colors.length);
    mesh.instanceColor!.needsUpdate = true;
    mesh.count = data.clusters * FOREST_CROWNS;
    mesh.computeBoundingSphere();
    // Vertex LOD broadens far crowns; keep CPU culling conservative for that displacement.
    if (mesh.boundingSphere) mesh.boundingSphere.radius += 32;
    mesh.position.set(x, 0, z);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    const bytes =
      mesh.instanceMatrix.array.byteLength +
      mesh.instanceColor!.array.byteLength +
      Object.values(geometry.attributes).reduce(
        (sum, a) => sum + a.array.byteLength,
        0,
      );
    this.patches.set(key, { mesh, count: data.clusters, x, z, bytes });
    this.maskLegacy(this.patches.get(key)!);
    this.scene.add(mesh);
    freezeWorldTransforms(mesh);
    this.stats.bytes += bytes;
    this.nextScan = 0;
    this.stats.attachMs = performance.now() - started;
  }
  /** Legacy trees do not fade: suppress proxies inside actual full-detail footprints. */
  setNearCoverage(coverage: ReadonlySet<string>): void {
    if (this.config.generatorVersion === 2) return;
    this.legacyCoverage = coverage;
    for (const patch of this.patches.values()) this.maskLegacy(patch);
  }
  private maskLegacy(patch: ForestPatch): void {
    if (this.config.generatorVersion === 2) return;
    const geometry = patch.mesh.geometry,
      anchor = geometry.getAttribute("forestAnchor"),
      coverage = geometry.getAttribute(
        "forestCoverage",
      ) as THREE.InstancedBufferAttribute;
    for (let i = 0; i < anchor.count; i += FOREST_CROWNS) {
      const x = Math.floor((patch.x + anchor.getX(i)) / this.config.chunkSize),
        z = Math.floor((patch.z + anchor.getZ(i)) / this.config.chunkSize);
      const value = this.legacyCoverage.has(`${x},${z}`) ? 0 : 1;
      for (let j = 0; j < FOREST_CROWNS; j++) coverage.setX(i + j, value);
    }
    coverage.needsUpdate = true;
  }
  update(position: THREE.Vector3, now: number, streaming: boolean): void {
    const started = performance.now(),
      dt = this.last ? (now - this.last) / 1000 : 0;
    this.last = now;
    this.clock.value = now / 1000;
    this.quality.update(
      dt,
      1000 / (this.config.targetFPS ?? 60),
      this.adaptive && this.enabled && (!streaming || this.stats.clusters > 0),
    );
    this.density.value = this.quality.value;
    this.nearEnd.value = Math.max(
      64,
      ((this.config.detailDistance ?? 3) - 1) *
        this.config.chunkSize *
        (this.config.objectDetail ?? 1),
    );
    const radius =
      Math.min(4000, this.config.renderDistance * this.config.chunkSize) *
      (0.55 + this.quality.value * 0.45);
    this.reach.value = radius;
    // GPU does near/far morphs; CPU checks only tile bounds at 2 Hz or after area/settings changes.
    const x = Math.floor(position.x / 128),
      z = Math.floor(position.z / 128),
      changed =
        x !== this.lastX ||
        z !== this.lastZ ||
        Math.abs(radius - this.radius) > 64;
    if (now >= this.nextScan || changed) {
      this.nextScan = now + 500;
      this.lastX = x;
      this.lastZ = z;
      this.radius = radius;
      let clusters = 0,
        triangles = 0,
        patches = 0;
      const size = this.config.chunkSize * 8;
      for (const patch of this.patches.values()) {
        const dx = Math.max(
            patch.x - position.x,
            0,
            position.x - patch.x - size,
          ),
          dz = Math.max(patch.z - position.z, 0, position.z - patch.z - size),
          distance = Math.hypot(dx, dz);
        // Hysteresis at tile boundaries; the shader already fades before this conservative limit.
        patch.mesh.visible =
          this.enabled && distance < radius + (patch.mesh.visible ? 160 : 96);
        const draw = Math.min(
          patch.count * FOREST_CROWNS,
          Math.ceil(patch.count * Math.min(1, this.quality.value + 0.1)) *
            FOREST_CROWNS,
        );
        patch.mesh.count = draw;
        if (patch.mesh.visible) {
          patches++;
          clusters += draw / FOREST_CROWNS;
          triangles += draw * FOREST_CROWN_TRIANGLES;
        }
      }
      Object.assign(this.stats, {
        patches,
        clusters,
        triangles,
        quality: this.quality.value,
      });
      for (const [key, value] of Object.entries(this.stats))
        profiler.setCounter(`forest.${key}`, value);
    }
    this.stats.updateMs = performance.now() - started;
  }
  remove(key: string): void {
    const patch = this.patches.get(key);
    if (!patch) return;
    this.stats.bytes -= patch.bytes;
    this.batches.release(patch.mesh);
    this.patches.delete(key);
  }
  clear(): void {
    for (const key of this.patches.keys()) this.remove(key);
    this.last = 0;
    this.nextScan = 0;
    Object.assign(this.stats, { patches: 0, clusters: 0, triangles: 0 });
  }
  dispose(): void {
    this.clear();
    this.batches.dispose();
    this.material.dispose();
    this.geometry.dispose();
  }
}
