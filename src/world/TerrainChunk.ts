import { vegetationWeather } from "../weather/WeatherUniforms";
import { profileObject } from "../profiling/ProfileTags";
import { cameraPosition, positionWorld, renderGroup, uniform } from "three/tsl";
import { TerrainMorph } from "./TerrainMorph";
import { RiverSpringMeshes } from "./RiverSpringMeshes";
import { inlandWaterGeometry } from "./SurfaceMaterials";
import { VegetationModels, type VegetationModel } from "./VegetationModels";
import { terrainGeometry } from "./TerrainGeometry";
import { VegetationBatchPool } from "./VegetationBatchPool";
import { InstanceRaycastIndex } from "../resources/InstanceRaycastIndex";
import { freezeWorldTransforms } from "./StaticWorldTransforms";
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
  private fadeStart = uniform(180).setGroup(renderGroup);
  private fadeEnd = uniform(256).setGroup(renderGroup);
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
  private raycastIndices = new Map<THREE.InstancedMesh, InstanceRaycastIndex>();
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
  private boundsMatrix = new THREE.Matrix4();
  private detailWork: Generator<void> | null = null;
  onBatchDispose: () => void = () => {};
  onInstanceChanged: (mesh: THREE.InstancedMesh, index: number) => void =
    () => {};
  get vegetationMeshes(): readonly THREE.InstancedMesh[] {
    return this.instances;
  }
  get detailsPending(): boolean {
    return this.detailWork !== null;
  }
  advanceDetails(deadline: number): void {
    while (this.detailWork && performance.now() < deadline) {
      if (this.detailWork.next().done) this.detailWork = null;
    }
  }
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
    deferDetails = false,
  ) {
    this.geometry = terrainGeometry(data, size, false);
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
    this.detailWork = this.buildDetails(
      data,
      x,
      z,
      size,
      resources,
      seed,
      isRemoved,
      isFoodRemoved,
      version,
    );
    freezeWorldTransforms(this.group);
    if (!deferDetails) this.advanceDetails(Infinity);
  }
  private *buildDetails(
    data: ChunkData,
    x: number,
    z: number,
    size: number,
    resources: DetailResources,
    seed: string,
    isRemoved: (id: string) => boolean,
    isFoodRemoved: (id: string) => boolean,
    version: 1 | 2,
  ): Generator<void> {
    const indexed: { detail: Detail; id: string }[] = [];
    for (let index = 0; index < data.details.length; index++) {
      const d = data.details[index];
      if (d.kind === "grass") {
        // The streamed grass layer replaces old decorative cones, without altering generation IDs.
        if (!d.decoration) continue;
        if (data.grassCoverage) {
          const n =
            data.gridResolution ??
            Math.round(Math.sqrt(data.grassCoverage.length)) - 1;
          const ix = Math.max(0, Math.min(n, Math.round((d.x / size) * n)));
          const iz = Math.max(0, Math.min(n, Math.round((d.z / size) * n)));
          if (data.grassCoverage[iz * (n + 1) + ix] < 0.05) continue;
        }
      }
      const food = ["berries", "mushrooms", "edible-plant"].includes(d.kind);
      if (food) {
        const id = `f${version}:${encodeURIComponent(seed)}:${size}:${x},${z}:${d.kind}:${d.spawnIndex ?? index}`;
        this.foodInstances.set(id, {
          id,
          kind: d.kind as FoodKind,
          detail: d,
          removed: false,
        });
        if (!isRemoved(id)) indexed.push({ detail: d, id });
      } else {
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
        if (!id || !isRemoved(id)) indexed.push({ detail: d, id });
      }
      if ((index + 1) % 64 === 0) yield;
    }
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
      yield;
    }
    for (const batch of this.batchesToBuild.values())
      yield* this.createInstances(
        batch.kind,
        batch.items,
        resources,
        batch.ids,
        batch.models,
      );
    this.batchesToBuild.clear();
    for (const [id, food] of this.foodInstances)
      if (food.removed || isFoodRemoved(id)) {
        food.removed = false;
        this.setFoodRemoved(id, true);
      }
    for (const [id, resource] of this.resourceInstances)
      if (resource.removed || isRemoved(id)) {
        resource.removed = false;
        this.hideResource(id);
      }
    for (const mesh of this.instances) mesh.visible = true;
    freezeWorldTransforms(this.group);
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
  private *createInstances(
    kind: DetailKind | "trunk",
    items: Detail[],
    resources: DetailResources,
    ids: string[],
    models: (VegetationModel | undefined)[],
  ): Generator<void> {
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
    this.instances.push(mesh);
    mesh.visible = false;
    mesh.userData.regionalEligible = ![
      "berries",
      "mushrooms",
      "edible-plant",
    ].includes(kind);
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
      color = new THREE.Color(),
      partSphere = new THREE.Sphere();
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    mesh.boundingSphere = new THREE.Sphere().makeEmpty();
    for (let i = 0; i < items.length; i++) {
      const d = items[i];
      const model = models[i];
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(0, d.rotation, kind === "rock" ? d.tint * 0.5 : 0);
      dummy.scale.set(d.scale, d.scale * (0.8 + d.tint * 0.4), d.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.getMatrixAt(i, this.boundsMatrix);
      partSphere
        .copy(mesh.geometry.boundingSphere!)
        .applyMatrix4(this.boundsMatrix);
      mesh.boundingSphere.union(partSphere);
      color.setRGB(
        0.8 + d.tint * 0.2,
        0.85 + d.tint * 0.15,
        0.8 + d.tint * 0.2,
      );
      if (model) color.copy(model.color).multiplyScalar(0.85 + d.tint * 0.3);
      mesh.setColorAt(i, color);
      if ((i + 1) % 64 === 0) yield;
    }
    mesh.instanceMatrix.addUpdateRange(0, items.length * 16);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.addUpdateRange(0, items.length * 3);
    mesh.instanceColor!.needsUpdate = true;
    if (kind !== "grass") {
      if (!["berries", "mushrooms", "edible-plant"].includes(kind)) {
        this.resourceMeshes.push(mesh);
        this.instanceIds.set(mesh, ids);
      }
      for (let index = 0; index < ids.length; index++) {
        const id = ids[index];
        const entries = this.instanceAddresses.get(id) ?? [];
        entries.push({ mesh, index });
        this.instanceAddresses.set(id, entries);
        if ((index + 1) % 64 === 0) yield;
      }
      if (mesh.boundingSphere) mesh.boundingSphere.radius += 1;
    }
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
      this.onInstanceChanged(mesh, index);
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
  raycastResources(
    raycaster: THREE.Raycaster,
    hits: THREE.Intersection[],
  ): number {
    if (this.detailsPending) return 0;
    let tested = 0;
    for (const mesh of this.resourceMeshes) {
      let index = this.raycastIndices.get(mesh);
      if (!index)
        this.raycastIndices.set(mesh, (index = new InstanceRaycastIndex(mesh)));
      tested += index.raycast(raycaster, hits);
    }
    return tested;
  }
  hideResource(id: string): boolean {
    const resource = this.resourceInstances.get(id);
    if (!resource || resource.removed) return false;
    resource.removed = true;
    for (const { mesh, index } of this.instanceAddresses.get(id) ?? []) {
      mesh.setMatrixAt(index, this.zeroMatrix);
      this.onInstanceChanged(mesh, index);
      this.raycastIndices.get(mesh)?.refit(index);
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
      this.onInstanceChanged(mesh, index);
      this.raycastIndices.get(mesh)?.refit(index);
      mesh.instanceMatrix.addUpdateRange(index * 16, 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  dispose(): void {
    this.onBatchDispose();
    this.detailWork?.return(undefined);
    this.detailWork = null;
    this.batchesToBuild.clear();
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
    this.raycastIndices.clear();
    this.group.clear();
  }
}
