import * as THREE from "three/webgpu";
export const sceneCategories = [
  "Terrain",
  "Vegetation",
  "Wildlife",
  "Weather",
  "Buildings",
  "POIs",
  "Caves",
  "Water",
  "Player",
  "Effects",
  "Other",
] as const;
export type SceneCategory = (typeof sceneCategories)[number];
export interface ObjectRow {
  id: number;
  parent: number | null;
  name: string;
  type: string;
  category: string;
  feature: string;
  depth: number;
  visible: boolean;
  mesh: boolean;
  instanced: boolean;
  instances: number;
  triangles: number;
  geometryBytes: number;
  textureBytes: number;
  materials: number;
  textures: number;
  geometry: string;
  transparent: boolean;
  shadow: boolean;
  renderOrder: number;
  culled: boolean;
}
export interface SceneGroup {
  name: string;
  objects: number;
  visible: number;
  meshes: number;
  instanced: number;
  instances: number;
  triangles: number;
  geometryBytes: number;
  textureBytes: number;
  materials: number;
  textures: number;
  geometries: number;
  shadows: number;
}
function geometryBuffers(g: THREE.BufferGeometry): ArrayBufferLike[] {
  return [...Object.values(g.attributes), ...(g.index ? [g.index] : [])].map(
    (a) =>
      ("isInterleavedBufferAttribute" in a
        ? (a as THREE.InterleavedBufferAttribute).data.array
        : a.array
      ).buffer,
  );
}
function textureEstimate(texture: THREE.Texture): number {
  const image = texture.image as
    | {
        width?: number;
        height?: number;
        depth?: number;
        data?: ArrayBufferView;
      }
    | undefined;
  if (image?.data) return image.data.byteLength;
  const bytes =
    texture.type === THREE.FloatType
      ? 16
      : texture.type === THREE.HalfFloatType
        ? 8
        : 4;
  return (
    (image?.width ?? 0) *
    (image?.height ?? 0) *
    (image?.depth ?? 1) *
    bytes *
    (texture.generateMipmaps ? 4 / 3 : 1)
  );
}
function texturesOf(material: THREE.Material): THREE.Texture[] {
  const set = new Set<THREE.Texture>();
  for (const v of Object.values(material))
    if (v && typeof v === "object" && (v as THREE.Texture).isTexture)
      set.add(v as THREE.Texture);
  // Node graphs may hide texture uniforms: not traversed recursively. Counts are attached references only.
  return [...set];
}
export class SceneInspector {
  rows: ObjectRow[] = [];
  groups: SceneGroup[] = [];
  geometries = 0;
  textures = 0;
  geometryBytes = 0;
  textureBytes = 0;
  lights = 0;
  activeLights = 0;
  shadowLights = 0;
  truncated = false;
  refreshed = 0;
  readonly objects = new Map<number, THREE.Object3D>();
  private helper: THREE.Box3Helper | null = null;
  private selected: number | null = null;
  readonly custom = new Map<number, string>();
  constructor(private scene: THREE.Scene) {}
  tag(object: THREE.Object3D, category: string): void {
    this.custom.set(object.id, category);
  }
  refresh(now: number, force = false): void {
    if (!force && now - this.refreshed < 1500) return;
    this.refreshed = now;
    this.rows = [];
    this.objects.clear();
    this.truncated = false;
    this.lights = 0;
    this.activeLights = 0;
    this.shadowLights = 0;
    const geometries = new Set<THREE.BufferGeometry>(),
      textures = new Set<THREE.Texture>(),
      buffers = new Set<ArrayBufferLike>(),
      groups = new Map<
        string,
        {
          stats: SceneGroup;
          geometries: Set<THREE.BufferGeometry>;
          textures: Set<THREE.Texture>;
          materials: Set<THREE.Material>;
          buffers: Set<ArrayBufferLike>;
        }
      >();
    const visit = (
      object: THREE.Object3D,
      category: string,
      feature: string,
      visible: boolean,
      depth: number,
    ): void => {
      if (object.userData.profilerOverlay) return;
      if (this.rows.length >= 6000) {
        this.truncated = true;
        return;
      }
      category =
        this.custom.get(object.id) ??
        object.userData.profileCategory ??
        category;
      feature = object.userData.profileFeature ?? feature;
      const shown = visible && object.visible,
        mesh = object as THREE.Mesh,
        instanced = object as THREE.InstancedMesh;
      if ((object as THREE.Light).isLight) {
        this.lights++;
        if (object.castShadow) this.shadowLights++;
        if (
          shown &&
          ["PointLight", "SpotLight"].includes(object.type) &&
          (object as THREE.Light).intensity > 0
        )
          this.activeLights++;
      }
      const materials = mesh.material
          ? Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material]
          : [],
        refs = new Set(materials.flatMap(texturesOf));
      const geometry = mesh.geometry,
        instances = instanced.isInstancedMesh
          ? instanced.count
          : mesh.isMesh
            ? 1
            : 0;
      const indexCount = geometry
        ? (geometry.index?.count ??
          geometry.getAttribute("position")?.count ??
          0)
        : 0;
      const triangleCount = mesh.isMesh
        ? Math.floor(Math.min(indexCount, geometry.drawRange.count) / 3) *
          instances
        : 0;
      const ownBuffers = new Set(geometry ? geometryBuffers(geometry) : []);
      if (instanced.isInstancedMesh) {
        ownBuffers.add(instanced.instanceMatrix.array.buffer);
        if (instanced.instanceColor)
          ownBuffers.add(instanced.instanceColor.array.buffer);
      }
      for (const b of ownBuffers) buffers.add(b);
      if (geometry) geometries.add(geometry);
      for (const t of refs) textures.add(t);
      const row: ObjectRow = {
        id: object.id,
        parent: object.parent?.id ?? null,
        name: object.name || `${object.type} #${object.id}`,
        type: object.type,
        category,
        feature,
        depth,
        visible: shown,
        mesh: !!mesh.isMesh,
        instanced: !!instanced.isInstancedMesh,
        instances,
        triangles: triangleCount,
        geometryBytes: [...ownBuffers].reduce((s, b) => s + b.byteLength, 0),
        textureBytes: [...refs].reduce((s, t) => s + textureEstimate(t), 0),
        materials: materials.length,
        textures: refs.size,
        geometry: geometry?.uuid ?? "—",
        transparent: materials.some((m) => m.transparent),
        shadow: object.castShadow,
        renderOrder: object.renderOrder,
        culled: object.frustumCulled,
      };
      this.rows.push(row);
      this.objects.set(object.id, object);
      if (!groups.has(category))
        groups.set(category, {
          stats: {
            name: category,
            objects: 0,
            visible: 0,
            meshes: 0,
            instanced: 0,
            instances: 0,
            triangles: 0,
            geometryBytes: 0,
            textureBytes: 0,
            materials: 0,
            textures: 0,
            geometries: 0,
            shadows: 0,
          },
          geometries: new Set(),
          textures: new Set(),
          materials: new Set(),
          buffers: new Set(),
        });
      const group = groups.get(category)!,
        s = group.stats;
      s.objects++;
      s.visible += +shown;
      s.meshes += +!!mesh.isMesh;
      s.instanced += +!!instanced.isInstancedMesh;
      s.instances += instances;
      s.triangles += triangleCount;
      s.shadows += +object.castShadow;
      if (geometry) group.geometries.add(geometry);
      for (const t of refs) group.textures.add(t);
      for (const m of materials) group.materials.add(m);
      for (const b of ownBuffers) group.buffers.add(b);
      for (const child of object.children)
        visit(child, category, feature, shown, depth + 1);
    };
    for (const child of this.scene.children) visit(child, "Other", "", true, 0);
    this.groups = [...groups.values()].map((g) => ({
      ...g.stats,
      geometryBytes: [...g.buffers].reduce((s, b) => s + b.byteLength, 0),
      textureBytes: [...g.textures].reduce((s, t) => s + textureEstimate(t), 0),
      materials: g.materials.size,
      textures: g.textures.size,
      geometries: g.geometries.size,
    }));
    this.geometries = geometries.size;
    this.textures = textures.size;
    this.geometryBytes = [...buffers].reduce((s, b) => s + b.byteLength, 0);
    this.textureBytes = [...textures].reduce(
      (s, t) => s + textureEstimate(t),
      0,
    );
    if (this.selected !== null && !this.objects.has(this.selected))
      this.select(null);
    for (const id of this.custom.keys())
      if (!this.objects.has(id)) this.custom.delete(id);
  }
  select(id: number | null): void {
    this.selected = id;
    if (id === null && !this.helper) return;
    if (!this.helper) {
      this.helper = new THREE.Box3Helper(new THREE.Box3(), 0xffce65);
      this.helper.userData.profilerOverlay = true;
      this.helper.renderOrder = 30000;
      this.scene.add(this.helper);
    }
    const object = id === null ? null : this.objects.get(id);
    this.helper.visible = !!object;
    if (object) {
      this.helper.box.setFromObject(object);
      this.helper.visible = !this.helper.box.isEmpty();
    }
  }
  details(): unknown {
    const object =
      this.selected === null ? null : this.objects.get(this.selected);
    if (!object) return null;
    const box = new THREE.Box3().setFromObject(object),
      position = object.getWorldPosition(new THREE.Vector3());
    const mesh = object as THREE.Mesh,
      geometry = mesh.geometry,
      materials = mesh.material
        ? Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material]
        : [];
    return {
      id: object.id,
      name: object.name || object.type,
      position: position.toArray(),
      bounds: box.isEmpty()
        ? null
        : { min: box.min.toArray(), max: box.max.toArray() },
      visible: object.visible,
      frustumCulled: object.frustumCulled,
      castShadow: object.castShadow,
      receiveShadow: object.receiveShadow,
      metadata: this.rows.find((r) => r.id === object.id),
      geometry: geometry
        ? {
            uuid: geometry.uuid,
            vertices: geometry.getAttribute("position")?.count,
            indexCount: geometry.index?.count ?? 0,
            attributes: Object.entries(geometry.attributes).map(
              ([name, a]) => ({ name, count: a.count, itemSize: a.itemSize }),
            ),
            drawRange: geometry.drawRange,
          }
        : null,
      materials: materials.map((m) => ({
        uuid: m.uuid,
        type: m.type,
        name: m.name,
        transparent: m.transparent,
        opacity: m.opacity,
        depthWrite: m.depthWrite,
      })),
      note: "Instanced meshes are selected as an entire batch. Triangle counts are static estimates, not frustum-visible primitives. Shared resource attribution is non-additive.",
    };
  }
  releaseCache(): void {
    this.objects.clear();
    this.rows = [];
    this.groups = [];
    this.refreshed = 0;
    this.select(null);
  }
  dispose(): void {
    if (this.helper) {
      this.helper.removeFromParent();
      this.helper.geometry.dispose();
      (this.helper.material as THREE.Material).dispose();
    }
    this.helper = null;
    this.objects.clear();
    this.rows = [];
    this.groups = [];
    this.custom.clear();
  }
}
