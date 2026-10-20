import * as THREE from "three/webgpu";
import RAPIER from "@dimforge/rapier3d-compat";
import { groups, Layers, type PhysicsWorld } from "../physics/PhysicsWorld";
import type { CaveData, CaveOre } from "./CaveTypes";
import { oreDefinitions } from "./UndergroundResourceGenerator";
import type { ChunkResource } from "../world/TerrainChunk";
import type { HarvestChunk } from "../resources/ResourceTargeting";
import type { UndergroundLightingManager } from "./UndergroundLightingManager";
export interface CaveAssets {
  rock: THREE.MeshStandardNodeMaterial;
  ore: THREE.MeshStandardNodeMaterial;
  surfaceRock: THREE.MeshStandardNodeMaterial;
  wood: THREE.MeshStandardNodeMaterial;
  glow: THREE.MeshStandardNodeMaterial;
  water: THREE.MeshStandardNodeMaterial;
  cone: THREE.BufferGeometry;
  crystal: THREE.BufferGeometry;
  box: THREE.BufferGeometry;
  stone: THREE.BufferGeometry;
}
export class CaveRegion implements HarvestChunk {
  readonly group = new THREE.Group();
  readonly resourceMeshes: THREE.InstancedMesh[] = [];
  readonly resources = new Map<string, ChunkResource>();
  readonly oreColliders = new Map<string, RAPIER.Collider>();
  readonly colliders: RAPIER.Collider[] = [];
  readonly mesh: THREE.Mesh;
  private geometry = new THREE.BufferGeometry();
  private waterGeometry?: THREE.BufferGeometry;
  private batches: THREE.InstancedMesh[] = [];
  private owners = new Map<THREE.Object3D, string[]>();
  private addresses = new Map<
    string,
    { mesh: THREE.InstancedMesh; index: number; ore: CaveOre }
  >();
  private dummy = new THREE.Object3D();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  constructor(
    readonly data: CaveData,
    scene: THREE.Scene,
    private physics: PhysicsWorld,
    assets: CaveAssets,
    lighting: UndergroundLightingManager,
    isRemoved: (id: string) => boolean,
  ) {
    const n = data.network,
      origin = n.origin;
    this.group.position.set(...origin);
    this.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(data.positions, 3),
    );
    this.geometry.setAttribute(
      "normal",
      new THREE.BufferAttribute(data.normals, 3),
    );
    this.geometry.setAttribute(
      "color",
      new THREE.BufferAttribute(data.colors, 3),
    );
    this.geometry.setAttribute(
      "entryGlow",
      new THREE.BufferAttribute(data.entryGlow, 1),
    );
    this.geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
    this.geometry.computeBoundingSphere();
    this.mesh = new THREE.Mesh(this.geometry, assets.rock);
    this.group.add(this.mesh);
    // Exactly the same buffers and coordinate transform as the visible shell.
    this.colliders.push(
      physics.world.createCollider(
        RAPIER.ColliderDesc.trimesh(
          data.positions,
          data.indices,
          RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
        )
          .setTranslation(...origin)
          .setCollisionGroups(groups(Layers.terrain))
          .setFriction(0.9),
      ),
    );
    const batch = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
    ) => {
      const m = new THREE.InstancedMesh(geometry, material, 1024);
      m.count = 0;
      this.batches.push(m);
      this.group.add(m);
      return m;
    };
    const decor = batch(assets.cone, assets.ore),
      glow = batch(assets.crystal, assets.glow),
      rubble = batch(assets.stone, assets.ore),
      surfaceRubble = batch(assets.stone, assets.surfaceRock);
    const color = new THREE.Color();
    for (const d of data.decorations) {
      const m =
        d.kind === "crystal" || d.kind === "mushroom"
          ? glow
          : d.kind === "rubble"
            ? d.exposed
              ? surfaceRubble
              : rubble
            : decor;
      this.dummy.position.set(
        d.position[0] - origin[0],
        d.position[1] - origin[1] + (d.kind === "stalactite" ? d.scale[1] : 0),
        d.position[2] - origin[2],
      );
      this.dummy.rotation.set(d.kind === "stalactite" ? Math.PI : 0, d.yaw, 0);
      this.dummy.scale.set(...d.scale);
      this.dummy.updateMatrix();
      m.setMatrixAt(m.count, this.dummy.matrix);
      color.set(
        d.kind === "crystal"
          ? "#65bfd1"
          : d.kind === "mushroom"
            ? "#74a684"
            : data.network.temperature < 3
              ? "#9dbbc4"
              : "#8b806a",
      );
      m.setColorAt(m.count++, color);
      if (d.kind === "pillar" || (d.kind === "stalagmite" && d.scale[1] > 1.5))
        this.colliders.push(
          physics.world.createCollider(
            RAPIER.ColliderDesc.cone(
              d.scale[1] / 2,
              Math.max(d.scale[0], d.scale[2]) * 0.7,
            )
              .setTranslation(
                d.position[0],
                d.position[1] + d.scale[1] / 2,
                d.position[2],
              )
              .setCollisionGroups(groups(Layers.obstacle)),
          ),
        );
      if (d.kind === "rubble" && d.scale[0] > 1)
        this.colliders.push(
          physics.world.createCollider(
            RAPIER.ColliderDesc.ball(Math.min(...d.scale) * 0.75)
              .setTranslation(...d.position)
              .setCollisionGroups(groups(Layers.obstacle)),
          ),
        );
    }
    const mining = batch(assets.box, assets.wood);
    for (const part of data.mine) {
      this.dummy.position.set(
        part.position[0] - origin[0],
        part.position[1] - origin[1],
        part.position[2] - origin[2],
      );
      this.dummy.rotation.set(0, part.yaw, 0);
      this.dummy.scale.set(...part.scale);
      this.dummy.updateMatrix();
      mining.setMatrixAt(mining.count, this.dummy.matrix);
      mining.setColorAt(
        mining.count++,
        color.set(
          part.kind === "rail"
            ? "#646c70"
            : part.kind === "lantern"
              ? "#f5ba5d"
              : "#8d6c47",
        ),
      );
      if (part.kind === "beam")
        this.colliders.push(
          physics.world.createCollider(
            RAPIER.ColliderDesc.cuboid(
              part.scale[0] / 2,
              part.scale[1] / 2,
              part.scale[2] / 2,
            )
              .setTranslation(...part.position)
              .setRotation({
                x: 0,
                y: Math.sin(part.yaw / 2),
                z: 0,
                w: Math.cos(part.yaw / 2),
              })
              .setCollisionGroups(groups(Layers.obstacle)),
          ),
        );
    }
    for (const kind of [
      "copper-ore",
      "tin-ore",
      "iron-ore",
      "crystal",
    ] as const) {
      const ores = data.ores.filter((o) => o.kind === kind && !isRemoved(o.id));
      if (!ores.length) continue;
      const m = batch(
          kind === "crystal" ? assets.crystal : assets.stone,
          kind === "crystal" ? assets.glow : assets.ore,
        ),
        ids: string[] = [];
      this.resourceMeshes.push(m);
      this.owners.set(m, ids);
      for (const ore of ores) {
        const index = m.count++;
        this.dummy.position.set(
          ore.position[0] - origin[0],
          ore.position[1] - origin[1],
          ore.position[2] - origin[2],
        );
        this.dummy.rotation.set(0, index * 0.79, 0);
        this.dummy.scale.set(
          ore.scale,
          ore.scale * (kind === "crystal" ? 1.6 : 0.85),
          ore.scale,
        );
        this.dummy.updateMatrix();
        m.setMatrixAt(index, this.dummy.matrix);
        m.setColorAt(index, color.set(oreDefinitions[kind].color));
        ids.push(ore.id);
        this.addresses.set(ore.id, { mesh: m, index, ore });
        this.resources.set(ore.id, {
          id: ore.id,
          kind: "rock",
          ore: kind,
          detail: {
            kind: "rock",
            x: ore.position[0] - origin[0],
            y: ore.position[1],
            z: ore.position[2] - origin[2],
            scale: ore.scale,
            rotation: 0,
            tint: 0.5,
          },
          chunkX: Math.floor(ore.position[0] / 128),
          chunkZ: Math.floor(ore.position[2] / 128),
          removed: false,
        });
        const collider = physics.world.createCollider(
          RAPIER.ColliderDesc.ball(ore.scale * 0.82)
            .setTranslation(
              ore.position[0],
              ore.position[1] + ore.scale * 0.3,
              ore.position[2],
            )
            .setCollisionGroups(groups(Layers.obstacle)),
        );
        this.oreColliders.set(ore.id, collider);
      }
    }
    for (const m of this.batches) {
      m.computeBoundingSphere();
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.instanceMatrix.needsUpdate = true;
    }
    if (data.water.length) {
      this.waterGeometry = new THREE.BufferGeometry();
      this.waterGeometry.setAttribute(
        "position",
        new THREE.BufferAttribute(data.water, 3),
      );
      this.waterGeometry.setAttribute(
        "waterFlowDepth",
        new THREE.BufferAttribute(
          new Float32Array(data.water.length).fill(0.3),
          3,
        ),
      );
      this.waterGeometry.computeVertexNormals();
      this.group.add(new THREE.Mesh(this.waterGeometry, assets.water));
    }
    scene.add(this.group);
    this.group.updateMatrixWorld(true);
  }
  resolveInstance(
    mesh: THREE.Object3D,
    index: number,
  ): ChunkResource | undefined {
    const id = this.owners.get(mesh)?.[index],
      r = id ? this.resources.get(id) : undefined;
    return r && !r.removed ? r : undefined;
  }
  hideResource(id: string): boolean {
    const a = this.addresses.get(id),
      r = this.resources.get(id);
    if (!a || !r || r.removed) return false;
    r.removed = true;
    a.mesh.setMatrixAt(a.index, this.zero);
    a.mesh.instanceMatrix.needsUpdate = true;
    const c = this.oreColliders.get(id);
    if (c) this.physics.world.removeCollider(c, false);
    this.oreColliders.delete(id);
    return true;
  }
  setResourceReaction(id: string, amount: number): void {
    const a = this.addresses.get(id),
      r = this.resources.get(id);
    if (!a || !r || r.removed) return;
    const o = a.ore,
      origin = this.data.network.origin;
    this.dummy.position.set(
      o.position[0] - origin[0] + amount * 0.025,
      o.position[1] - origin[1],
      o.position[2] - origin[2],
    );
    this.dummy.rotation.set(0, a.index * 0.79, amount * 0.03);
    this.dummy.scale.set(
      o.scale,
      o.scale * (o.kind === "crystal" ? 1.6 : 0.85),
      o.scale,
    );
    this.dummy.updateMatrix();
    a.mesh.setMatrixAt(a.index, this.dummy.matrix);
    a.mesh.instanceMatrix.needsUpdate = true;
  }
  get bytes(): number {
    return (
      this.data.positions.byteLength +
      this.data.normals.byteLength +
      this.data.colors.byteLength +
      this.data.entryGlow.byteLength +
      this.data.indices.byteLength +
      this.data.water.byteLength
    );
  }
  dispose(): void {
    this.group.removeFromParent();
    for (const c of [...this.colliders, ...this.oreColliders.values()])
      this.physics.world.removeCollider(c, false);
    this.oreColliders.clear();
    this.colliders.length = 0;
    for (const m of this.batches) m.dispose();
    this.geometry.dispose();
    this.waterGeometry?.dispose();
    this.resources.clear();
    this.addresses.clear();
    this.owners.clear();
    this.group.clear();
  }
}
