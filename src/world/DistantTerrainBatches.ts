import * as THREE from "three/webgpu";
import { HORIZON_SEGMENTS } from "./DistantTerrainData";
import { freezeWorldTransforms } from "./StaticWorldTransforms";
import { profileObject } from "../profiling/ProfileTags";

const VERTICES = (HORIZON_SEGMENTS + 1) ** 2 * 2;
const INDICES = HORIZON_SEGMENTS ** 2 * 30;
interface Source {
  mesh: THREE.Mesh;
  slot: number;
  sector: Sector;
}
interface Sector {
  key: string;
  mesh: THREE.Mesh;
  sources: Map<string, Source>;
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute;
  color: THREE.BufferAttribute;
  birth: THREE.BufferAttribute;
  index: THREE.BufferAttribute;
}

/** Four coarse heightfields per draw. Original data remains available for masks
 * and near/middle transition sampling. No terrain generation or simulation here.
 */
export class DistantTerrainBatches {
  readonly sectors = new Map<string, Sector>();
  readonly stats = { sectors: 0, bytes: 0, updateMs: 0, updates: 0 };
  private sources = new Map<string, Source>();
  private dirty = new Set<Sector>();
  private batching = false;
  private matrix = new THREE.Matrix4();
  private sphere = new THREE.Sphere();
  constructor(
    private scene: THREE.Scene,
    private span: number,
    private material: THREE.Material,
  ) {}
  get enabled(): boolean {
    return this.batching;
  }
  setEnabled(enabled: boolean): void {
    if (enabled === this.batching) return;
    this.batching = enabled;
    for (const sector of this.sectors.values()) {
      if (enabled) this.scene.add(sector.mesh);
      else sector.mesh.removeFromParent();
      for (const source of sector.sources.values()) {
        if (enabled) source.mesh.removeFromParent();
        else this.scene.add(source.mesh);
      }
    }
  }
  add(key: string, x: number, z: number, mesh: THREE.Mesh): void {
    this.remove(key);
    const sx = Math.floor(x / 2),
      sz = Math.floor(z / 2),
      sectorKey = `${sx},${sz}`;
    let sector = this.sectors.get(sectorKey);
    if (!sector) {
      const geometry = new THREE.BufferGeometry();
      const position = new THREE.BufferAttribute(
        new Float32Array(VERTICES * 4 * 3),
        3,
      );
      const normal = new THREE.BufferAttribute(
        new Float32Array(VERTICES * 4 * 3),
        3,
      );
      const color = new THREE.BufferAttribute(
        new Float32Array(VERTICES * 4 * 3),
        3,
      );
      const birth = new THREE.BufferAttribute(
        new Float32Array(VERTICES * 4),
        1,
      );
      const index = new THREE.BufferAttribute(new Uint32Array(INDICES * 4), 1);
      geometry.setAttribute("position", position);
      geometry.setAttribute("normal", normal);
      geometry.setAttribute("color", color);
      geometry.setAttribute("biomeColor", color);
      geometry.setAttribute("streamBirth", birth);
      geometry.setIndex(index);
      geometry.setDrawRange(0, 0);
      geometry.boundingSphere = new THREE.Sphere().makeEmpty();
      const combined = profileObject(
        new THREE.Mesh(geometry, this.material),
        "Terrain",
        "terrain",
        "Distant terrain sector",
      );
      combined.position.set(sx * this.span * 2, 0, sz * this.span * 2);
      combined.visible = false;
      freezeWorldTransforms(combined);
      sector = {
        key: sectorKey,
        mesh: combined,
        sources: new Map(),
        position,
        normal,
        color,
        birth,
        index,
      };
      this.sectors.set(sectorKey, sector);
      this.stats.sectors = this.sectors.size;
      this.stats.bytes +=
        position.array.byteLength +
        normal.array.byteLength +
        color.array.byteLength +
        birth.array.byteLength +
        index.array.byteLength;
      if (this.batching) this.scene.add(combined);
    }
    const slot = x - sx * 2 + (z - sz * 2) * 2;
    const source = { mesh, slot, sector };
    sector.sources.set(key, source);
    this.sources.set(key, source);
    const offset = slot * VERTICES;
    const geometry = mesh.geometry;
    const positions = geometry.getAttribute("position");
    for (let i = 0; i < positions.count; i++) {
      sector.position.setXYZ(
        offset + i,
        positions.getX(i) + mesh.position.x - sector.mesh.position.x,
        positions.getY(i),
        positions.getZ(i) + mesh.position.z - sector.mesh.position.z,
      );
    }
    for (const [attribute, name] of [
      [sector.normal, "normal"],
      [sector.color, "color"],
      [sector.birth, "streamBirth"],
    ] as const) {
      const input = geometry.getAttribute(name) as THREE.BufferAttribute;
      (attribute.array as Float32Array).set(
        input.array,
        offset * attribute.itemSize,
      );
    }
    for (const attribute of [
      sector.position,
      sector.normal,
      sector.color,
      sector.birth,
    ]) {
      attribute.addUpdateRange(
        offset * attribute.itemSize,
        positions.count * attribute.itemSize,
      );
      attribute.needsUpdate = true;
    }
    if (this.batching) mesh.removeFromParent();
    else this.scene.add(mesh);
    this.dirty.add(sector);
  }
  changed(key: string): void {
    const source = this.sources.get(key);
    if (source) this.dirty.add(source.sector);
  }
  remove(key: string): void {
    const source = this.sources.get(key);
    if (!source) return;
    source.mesh.removeFromParent();
    const sector = source.sector;
    sector.sources.delete(key);
    this.sources.delete(key);
    if (sector.sources.size) this.dirty.add(sector);
    else {
      this.dirty.delete(sector);
      this.sectors.delete(sector.key);
      sector.mesh.removeFromParent();
      sector.mesh.geometry.dispose();
      this.stats.bytes -=
        sector.position.array.byteLength +
        sector.normal.array.byteLength +
        sector.color.array.byteLength +
        sector.birth.array.byteLength +
        sector.index.array.byteLength;
      this.stats.sectors = this.sectors.size;
    }
  }
  flush(): void {
    if (!this.dirty.size) {
      this.stats.updateMs = 0;
      return;
    }
    const start = performance.now();
    for (const sector of this.dirty) {
      let count = 0;
      const sphere = sector.mesh.geometry.boundingSphere!.makeEmpty();
      for (const source of sector.sources.values()) {
        const geometry = source.mesh.geometry;
        if (!source.mesh.visible) continue;
        const indices = geometry.index!;
        const end = Math.min(
          indices.count,
          geometry.drawRange.start + geometry.drawRange.count,
        );
        for (let i = geometry.drawRange.start; i < end; i++)
          sector.index.setX(count++, indices.getX(i) + source.slot * VERTICES);
        if (end > geometry.drawRange.start) {
          this.matrix.makeTranslation(
            source.mesh.position.x - sector.mesh.position.x,
            0,
            source.mesh.position.z - sector.mesh.position.z,
          );
          this.sphere.copy(geometry.boundingSphere!).applyMatrix4(this.matrix);
          sphere.union(this.sphere);
        }
      }
      sector.index.clearUpdateRanges();
      if (count) sector.index.addUpdateRange(0, count);
      sector.index.needsUpdate = true;
      sector.mesh.geometry.setDrawRange(0, count);
      sector.mesh.visible = count > 0;
      this.stats.updates++;
    }
    this.dirty.clear();
    this.stats.updateMs = performance.now() - start;
  }
  clear(): void {
    for (const sector of this.sectors.values()) {
      sector.mesh.removeFromParent();
      sector.mesh.geometry.dispose();
    }
    for (const source of this.sources.values()) source.mesh.removeFromParent();
    this.sectors.clear();
    this.sources.clear();
    this.dirty.clear();
    this.stats.sectors = 0;
    this.stats.bytes = 0;
    this.stats.updateMs = 0;
  }
}
