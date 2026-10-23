import { vegetationWeather } from "../weather/WeatherUniforms";
import { profileObject } from "../profiling/ProfileTags";
import { cameraPosition, positionWorld, uniform } from "three/tsl";
import { TerrainMorph } from "./TerrainMorph";
import { RiverSpringMeshes } from "./RiverSpringMeshes";
import { inlandWaterGeometry } from "./SurfaceMaterials";
import { VegetationModels, type VegetationModel } from "./VegetationModels";
import { terrainGeometry } from "./TerrainGeometry";
import { VegetationBatchPool } from "./VegetationBatchPool";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { FoodKind } from "../survival/SurvivalService";
import * as THREE from "three/webgpu";
import type { ChunkData, Detail, DetailKind } from "./types";
import {
  isHarvestable,
  resourceId,
  type ResourceKind,
} from "../resources/ResourceIdentity";

export interface ChunkResource {
  id: string;
  kind: ResourceKind;
  detail: Detail;
  chunkX: number;
  chunkZ: number;
  removed: boolean;
  ore?: import("../underground/CaveTypes").OreKind;
}

function berryGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, tint: string) => {
    const c = new THREE.Color(tint),
      colors = new Float32Array(g.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = c.r;
      colors[i + 1] = c.g;
      colors[i + 2] = c.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  };
  add(
    new THREE.IcosahedronGeometry(0.52, 1)
      .scale(1, 0.85, 1)
      .translate(0, 0.46, 0),
    "#587345",
  );
  for (let i = 0; i < 9; i++) {
    const a = (i * Math.PI * 2) / 9;
    add(
      new THREE.IcosahedronGeometry(0.095, 0).translate(
        Math.sin(a) * 0.46,
        0.48 + (i % 3) * 0.1,
        Math.cos(a) * 0.46,
      ),
      "#c46d8d",
    );
  }
  const geometry = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return geometry;
}

/** Geometry/materials shared by every chunk; only instance buffers are chunk-local. */
export class DetailResources {
  readonly batches = new VegetationBatchPool();
  readonly vegetation = new VegetationModels();
  private fadeStart = uniform(180);
  private fadeEnd = uniform(256);
  private fading = false;
  updateFade(distance: number, enabled = true): void {
    if (!enabled) {
      if (!this.fading) return;
      for (const material of [
        ...Object.values(this.materials),
        this.vegetation.material,
      ]) {
        material.alphaHash = false;
        material.opacityNode = null;
        material.needsUpdate = true;
      }
      this.fading = false;
      return;
    }
    this.fadeEnd.value = distance;
    this.fadeStart.value = Math.max(24, distance - 90);
    if (this.fading) return;
    this.fading = true;
    const opacity = cameraPosition.xz
      .sub(positionWorld.xz)
      .length()
      .smoothstep(this.fadeStart, this.fadeEnd)
      .oneMinus();
    for (const material of [
      ...Object.values(this.materials),
      this.vegetation.material,
    ]) {
      material.alphaHash = true;
      material.opacityNode = opacity;
      material.needsUpdate = true;
    }
  }
  readonly geometries: Record<DetailKind | "trunk", THREE.BufferGeometry> = {
    tree: new THREE.ConeGeometry(3.7, 12, 7).translate(0, 9, 0),
    trunk: new THREE.CylinderGeometry(0.38, 0.65, 5, 5).translate(0, 2.4, 0),
    rock: new THREE.IcosahedronGeometry(1.8, 0).scale(1.3, 0.8, 1),
    bush: new THREE.IcosahedronGeometry(1.4, 0).scale(1.2, 0.8, 1),
    berries: berryGeometry(),
    mushrooms: new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.08, 0),
        new THREE.Vector2(0.09, 0.3),
        new THREE.Vector2(0.36, 0.3),
        new THREE.Vector2(0.3, 0.44),
        new THREE.Vector2(0.1, 0.53),
        new THREE.Vector2(0, 0.54),
      ],
      7,
    ),
    "edible-plant": new THREE.ConeGeometry(0.3, 0.7, 5).translate(0, 0.35, 0),
    grass: new THREE.ConeGeometry(0.65, 1.4, 3).translate(0, 0.6, 0),
  };
  readonly materials: Record<
    DetailKind | "trunk",
    THREE.MeshStandardNodeMaterial
  > = {
    tree: new THREE.MeshStandardNodeMaterial({
      color: "#31533d",
      roughness: 1,
      flatShading: true,
    }),
    trunk: new THREE.MeshStandardNodeMaterial({
      color: "#64503b",
      roughness: 1,
    }),
    rock: new THREE.MeshStandardNodeMaterial({
      color: "#85877a",
      roughness: 1,
      flatShading: true,
    }),
    bush: new THREE.MeshStandardNodeMaterial({
      color: "#53683b",
      roughness: 1,
      flatShading: true,
    }),
    berries: new THREE.MeshStandardNodeMaterial({
      vertexColors: true,
      roughness: 1,
      flatShading: true,
    }),
    mushrooms: new THREE.MeshStandardNodeMaterial({
      color: "#c79668",
      roughness: 1,
      flatShading: true,
    }),
    "edible-plant": new THREE.MeshStandardNodeMaterial({
      color: "#81a75b",
      roughness: 1,
      flatShading: true,
    }),
    grass: new THREE.MeshStandardNodeMaterial({
      color: "#75884c",
      roughness: 1,
    }),
  };
  constructor() {
    for (const kind of [
      "tree",
      "grass",
      "bush",
      "berries",
      "edible-plant",
    ] as const)
      vegetationWeather(this.materials[kind]);
  }
  dispose(): void {
    this.batches.dispose();
    this.vegetation.dispose();
    Object.values(this.geometries).forEach((g) => g.dispose());
    Object.values(this.materials).forEach((m) => m.dispose());
  }
}

export class TerrainChunk {
  readonly group = new THREE.Group();
  readonly foodInstances = new Map<
    string,
    { id: string; kind: FoodKind; detail: Detail; removed: boolean }
  >();
  readonly resourceInstances = new Map<string, ChunkResource>();
  readonly resourceMeshes: THREE.InstancedMesh[] = [];
  readonly terrainMesh: THREE.Mesh;
  readonly morph: TerrainMorph;
  private springMeshes: RiverSpringMeshes;
  private waterGeometry: THREE.BufferGeometry | null = null;
  private waterMesh: THREE.Mesh | null = null;
  private geometry: THREE.BufferGeometry;
  private instances: THREE.InstancedMesh[] = [];
  private batchesToBuild = new Map<
    string,
    {
      kind: DetailKind | "trunk";
      items: Detail[];
      ids: string[];
      models: (VegetationModel | undefined)[];
    }
  >();
  private instanceIds = new Map<THREE.Object3D, string[]>();
  private instanceAddresses = new Map<
    string,
    { mesh: THREE.InstancedMesh; index: number }[]
  >();
  private dummy = new THREE.Object3D();
  private zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  constructor(
    readonly data: ChunkData,
    x: number,
    z: number,
    size: number,
    material: THREE.Material,
    private resources: DetailResources,
    seed = "alpine-2408",
    isRemoved: (id: string) => boolean = () => false,
    isFoodRemoved: (id: string) => boolean = () => false,
    version: 1 | 2 = 1,
    waterMaterial?: THREE.Material,
  ) {
    this.geometry = terrainGeometry(data, size);
    this.morph = new TerrainMorph(this.geometry);
    this.terrainMesh = new THREE.Mesh(this.geometry, material);
    this.group.add(this.terrainMesh);
    this.group.position.set(x * size, 0, z * size);
    this.group.updateMatrix();
    this.group.matrixAutoUpdate = false;
    this.springMeshes = new RiverSpringMeshes(
      this.group,
      data.riverSprings ?? [],
      material,
      waterMaterial,
    );
    this.waterGeometry = inlandWaterGeometry(
      data.waterPositions,
      data.waterAttributes,
    );
    if (this.waterGeometry && waterMaterial) {
      this.waterMesh = new THREE.Mesh(this.waterGeometry, waterMaterial);
      this.group.add(this.waterMesh);
    }
    const indexed = data.details
      .map((d, index) => {
        const food = ["berries", "mushrooms", "edible-plant"].includes(d.kind);
        if (food) {
          const id = `f${version}:${encodeURIComponent(seed)}:${size}:${x},${z}:${d.kind}:${d.spawnIndex ?? index}`;
          this.foodInstances.set(id, {
            id,
            kind: d.kind as FoodKind,
            detail: d,
            removed: false,
          });
          return { detail: d, id };
        }
        const id = isHarvestable(d.kind)
          ? resourceId(seed, d.kind, x, z, d.spawnIndex ?? index, size, version)
          : "";
        if (id && !isRemoved(id))
          this.resourceInstances.set(id, {
            id,
            kind: d.kind as ResourceKind,
            detail: d,
            chunkX: x,
            chunkZ: z,
            removed: false,
          });
        return { detail: d, id };
      })
      .filter((item) => !item.id || !isRemoved(item.id));
    for (const kind of [
      "tree",
      "rock",
      "grass",
      "bush",
      "berries",
      "mushrooms",
      "edible-plant",
    ] as const) {
      const records = indexed.filter((item) => item.detail.kind === kind),
        items = records.map((item) => item.detail),
        ids = records.map((item) => item.id);
      if (!items.length) continue;
      if (version === 2 && kind === "tree") {
        for (const species of [
          "pine",
          "oak",
          "birch",
          "autumn",
          "dead",
          "snow-pine",
          "log",
        ] as const) {
          const selected = records.filter((r) =>
            species === "log"
              ? r.detail.decoration === "log"
              : r.detail.species === species && r.detail.decoration !== "log",
          );
          if (!selected.length) continue;
          const details = selected.map((r) => r.detail),
            keys = selected.map((r) => r.id);
          if (species === "log")
            this.addInstances(
              "trunk",
              details,
              resources,
              keys,
              resources.vegetation.decorations.log,
            );
          else {
            const model = resources.vegetation.trees[species];
            this.addInstances("tree", details, resources, keys, model.leaves);
            this.addInstances("trunk", details, resources, keys, model.trunk);
          }
        }
      } else if (version === 2 && kind === "grass") {
        for (const decoration of ["grass", "reed", "flower", "shrub"]) {
          const selected = records.filter(
            (r) => (r.detail.decoration ?? "grass") === decoration,
          );
          if (selected.length)
            this.addInstances(
              "grass",
              selected.map((r) => r.detail),
              resources,
              selected.map((r) => r.id),
              resources.vegetation.decorations[decoration],
            );
        }
      } else {
        this.addInstances(kind, items, resources, ids);
        if (kind === "tree") this.addInstances("trunk", items, resources, ids);
      }
    }
    for (const batch of this.batchesToBuild.values())
      this.createInstances(
        batch.kind,
        batch.items,
        resources,
        batch.ids,
        batch.models,
      );
    this.batchesToBuild.clear();
    for (const id of this.foodInstances.keys())
      if (isFoodRemoved(id)) this.setFoodRemoved(id, true);
    this.group.updateMatrixWorld(true);
  }
  private addInstances(
    kind: DetailKind | "trunk",
    items: Detail[],
    resources: DetailResources,
    ids: string[],
    model?: VegetationModel,
  ): void {
    const geometry = model?.geometry ?? resources.geometries[kind],
      material = model?.material ?? resources.materials[kind],
      key = `${kind}:${geometry.id}:${material.uuid}`;
    let batch = this.batchesToBuild.get(key);
    if (!batch) {
      batch = { kind, items: [], ids: [], models: [] };
      this.batchesToBuild.set(key, batch);
    }
    for (let i = 0; i < items.length; i++) {
      batch.items.push(items[i]);
      batch.ids.push(ids[i]);
      batch.models.push(model);
    }
  }
  private createInstances(
    kind: DetailKind | "trunk",
    items: Detail[],
    resources: DetailResources,
    ids: string[],
    models: (VegetationModel | undefined)[],
  ): void {
    const model = models[0];
    // Three's InstanceNode uses count-sized uniform arrays for <=1000 instances.
    // A different vegetation count then produces a new shader/pipeline per chunk.
    // >1000 selects instanced vertex attributes, keeping shader source independent
    // of population. Only mesh.count instances are actually submitted for drawing.
    const mesh = resources.batches.acquire(
      model?.geometry ?? resources.geometries[kind],
      model?.material ?? resources.materials[kind],
      items.length,
    );
    profileObject(
      mesh,
      "Vegetation",
      kind === "tree" || kind === "trunk"
        ? "trees"
        : kind === "grass"
          ? "grass"
          : kind === "rock"
            ? "rocks"
            : "decorations",
      `${kind} instances`,
    );
    mesh.count = items.length;
    const dummy = this.dummy,
      color = new THREE.Color();
    items.forEach((d, i) => {
      const model = models[i];
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(0, d.rotation, kind === "rock" ? d.tint * 0.5 : 0);
      dummy.scale.set(d.scale, d.scale * (0.8 + d.tint * 0.4), d.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.setRGB(
        0.8 + d.tint * 0.2,
        0.85 + d.tint * 0.15,
        0.8 + d.tint * 0.2,
      );
      if (model) color.copy(model.color).multiplyScalar(0.85 + d.tint * 0.3);
      mesh.setColorAt(i, color);
    });
    mesh.instanceMatrix.addUpdateRange(0, items.length * 16);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.addUpdateRange(0, items.length * 3);
    mesh.instanceColor!.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (kind !== "grass") {
      if (!["berries", "mushrooms", "edible-plant"].includes(kind)) {
        this.resourceMeshes.push(mesh);
        this.instanceIds.set(mesh, ids);
      }
      ids.forEach((id, index) => {
        const entries = this.instanceAddresses.get(id) ?? [];
        entries.push({ mesh, index });
        this.instanceAddresses.set(id, entries);
      });
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 1;
    }
    this.instances.push(mesh);
    this.group.add(mesh);
  }
  setFoodRemoved(id: string, removed: boolean): void {
    const node = this.foodInstances.get(id);
    if (!node || node.removed === removed) return;
    node.removed = removed;
    const d = node.detail;
    this.dummy.position.set(d.x, d.y, d.z);
    this.dummy.rotation.set(0, d.rotation, 0);
    this.dummy.scale.set(d.scale, d.scale * (0.8 + d.tint * 0.4), d.scale);
    this.dummy.updateMatrix();
    for (const { mesh, index } of this.instanceAddresses.get(id) ?? []) {
      mesh.setMatrixAt(index, removed ? this.zeroMatrix : this.dummy.matrix);
      mesh.instanceMatrix.addUpdateRange(index * 16, 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  resolveInstance(
    mesh: THREE.Object3D,
    instanceId: number,
  ): ChunkResource | undefined {
    const id = this.instanceIds.get(mesh)?.[instanceId],
      resource = id ? this.resourceInstances.get(id) : undefined;
    return resource && !resource.removed ? resource : undefined;
  }
  surfaceWaterVisible(visible: boolean): void {
    if (this.waterMesh) this.waterMesh.visible = visible;
    this.springMeshes.waterVisible(visible);
  }
  hideResource(id: string): boolean {
    const resource = this.resourceInstances.get(id);
    if (!resource || resource.removed) return false;
    resource.removed = true;
    for (const { mesh, index } of this.instanceAddresses.get(id) ?? []) {
      mesh.setMatrixAt(index, this.zeroMatrix);
      mesh.instanceMatrix.addUpdateRange(index * 16, 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
    return true;
  }
  setResourceReaction(id: string, amount: number): void {
    const resource = this.resourceInstances.get(id);
    if (!resource || resource.removed) return;
    const d = resource.detail;
    this.dummy.position.set(d.x + amount * 0.04, d.y, d.z);
    this.dummy.rotation.set(
      0,
      d.rotation,
      (resource.kind === "rock" ? d.tint * 0.5 : 0) + amount * 0.035,
    );
    this.dummy.scale.set(d.scale, d.scale * (0.8 + d.tint * 0.4), d.scale);
    this.dummy.updateMatrix();
    for (const { mesh, index } of this.instanceAddresses.get(id) ?? []) {
      mesh.setMatrixAt(index, this.dummy.matrix);
      mesh.instanceMatrix.addUpdateRange(index * 16, 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  dispose(): void {
    this.springMeshes.dispose();
    this.group.removeFromParent();
    this.geometry.dispose();
    this.waterGeometry?.dispose();
    this.instances.forEach((mesh) => this.resources.batches.release(mesh));
    this.instances.length = 0;
    this.foodInstances.clear();
    this.resourceInstances.clear();
    this.instanceAddresses.clear();
    this.instanceIds.clear();
    this.resourceMeshes.length = 0;
    this.group.clear();
  }
}
