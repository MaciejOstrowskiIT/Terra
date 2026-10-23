import * as THREE from "three/webgpu";

interface Slot {
  key: string;
  mesh: THREE.InstancedMesh;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  ownsGeometry: boolean;
  bytes: number;
}

/** Keeps object UUIDs and GPU attribute identities stable across chunk lifetimes. */
export class VegetationBatchPool {
  readonly stats = {
    created: 0,
    reused: 0,
    evicted: 0,
    active: 0,
    idle: 0,
    bytes: 0,
    idleBytes: 0,
  };
  private slots = new Map<THREE.InstancedMesh, Slot>();
  private active = new Set<THREE.InstancedMesh>();
  private idle = new Map<string, THREE.InstancedMesh[]>();
  private dead = false;
  constructor(
    private maxIdle = 1024,
    private maxPerKey = 128,
    private maxIdleBytes = 80 * 1024 * 1024,
  ) {}

  acquire(
    template: THREE.BufferGeometry,
    material: THREE.Material,
    count: number,
    createGeometry?: () => THREE.BufferGeometry,
  ): THREE.InstancedMesh {
    if (this.dead) throw new Error("Vegetation pool is disposed");
    const capacity = 2 ** Math.ceil(Math.log2(Math.max(1024, count))),
      key = `${template.id}:${material.uuid}:${capacity}`;
    const free = this.idle.get(key);
    let mesh = free?.pop();
    if (mesh) {
      this.stats.reused++;
      this.stats.idle--;
      this.stats.idleBytes -= this.slots.get(mesh)!.bytes;
      if (!free!.length) this.idle.delete(key);
    } else {
      const geometry = createGeometry?.() ?? template;
      mesh = new THREE.InstancedMesh(geometry, material, capacity);
      // Allocate once, before the first shader build. Never replace either array.
      mesh.instanceColor = new THREE.InstancedBufferAttribute(
        new Float32Array(capacity * 3),
        3,
      );
      const bytes =
        mesh.instanceMatrix.array.byteLength +
        mesh.instanceColor.array.byteLength +
        (createGeometry
          ? Object.values(geometry.attributes).reduce(
              (n, a) => n + a.array.byteLength,
              0,
            )
          : 0);
      this.slots.set(mesh, {
        key,
        mesh,
        geometry,
        material,
        ownsGeometry: !!createGeometry,
        bytes,
      });
      this.stats.created++;
      this.stats.bytes += bytes;
    }
    const slot = this.slots.get(mesh)!;
    mesh.geometry = slot.geometry;
    mesh.material = slot.material;
    const lease = Number(mesh.userData.vegetationLease ?? 0) + 1;
    mesh.userData = { vegetationLease: lease };
    mesh.count = count;
    mesh.visible = true;
    mesh.layers.set(0);
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.scale.set(1, 1, 1);
    mesh.matrixAutoUpdate = false;
    // A previous world-anchored chunk may have frozen this pooled object.
    mesh.matrixWorldAutoUpdate = true;
    mesh.updateMatrix();
    mesh.matrixWorldNeedsUpdate = true;
    mesh.boundingBox = null;
    mesh.boundingSphere = null;
    mesh.renderOrder = 0;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceColor!.clearUpdateRanges();
    this.active.add(mesh);
    this.stats.active++;
    return mesh;
  }

  release(mesh: THREE.InstancedMesh): void {
    if (!this.active.delete(mesh)) return;
    const slot = this.slots.get(mesh)!;
    mesh.userData.vegetationLease =
      Number(mesh.userData.vegetationLease ?? 0) + 1;
    mesh.visible = false;
    mesh.count = 0;
    mesh.removeFromParent();
    this.stats.active--;
    const free = this.idle.get(slot.key) ?? [];
    if (
      this.stats.idle >= this.maxIdle ||
      free.length >= this.maxPerKey ||
      this.stats.idleBytes + slot.bytes > this.maxIdleBytes ||
      this.dead
    ) {
      this.destroy(slot);
      return;
    }
    free.push(mesh);
    this.idle.set(slot.key, free);
    this.stats.idle++;
    this.stats.idleBytes += slot.bytes;
  }
  private destroy(slot: Slot): void {
    slot.mesh.removeFromParent();
    slot.mesh.dispose();
    if (slot.ownsGeometry) slot.geometry.dispose();
    this.slots.delete(slot.mesh);
    this.stats.bytes -= slot.bytes;
    this.stats.evicted++;
  }
  dispose(): void {
    this.dead = true;
    for (const slot of this.slots.values()) this.destroy(slot);
    this.active.clear();
    this.idle.clear();
    this.stats.active = this.stats.idle = 0;
    this.stats.idleBytes = 0;
  }
}
