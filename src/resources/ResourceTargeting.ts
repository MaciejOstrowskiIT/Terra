import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three/webgpu";
import { PLAYER_QUERY, type PhysicsWorld } from "../physics/PhysicsWorld";
import type { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
import { type TerrainChunk, type ChunkResource } from "../world/TerrainChunk";
import { profiler } from "../profiling/PerformanceProfiler";

export interface HarvestChunk {
  readonly group: THREE.Group;
  readonly resourceMeshes: THREE.InstancedMesh[];
  resolveInstance(
    mesh: THREE.Object3D,
    index: number,
  ): ChunkResource | undefined;
  hideResource(id: string): boolean;
  setResourceReaction(id: string, amount: number): void;
  raycastResources?(
    raycaster: THREE.Raycaster,
    hits: THREE.Intersection[],
  ): number;
}
export interface HarvestTarget {
  resource: ChunkResource;
  chunk: HarvestChunk;
  distance: number;
  point: THREE.Vector3;
}

/** Instanced-mesh hits identify the exact instance. Rapier blocks occluded hits. */
export class ResourceTargeting {
  readonly reach = 3;
  target: HarvestTarget | null = null;
  private raycaster = new THREE.Raycaster();
  private direction = new THREE.Vector3();
  private point = new THREE.Vector3();
  private hits: THREE.Intersection[] = [];
  private meshes: THREE.InstancedMesh[] = [];
  private owners = new Map<THREE.Object3D, HarvestChunk>();
  extras: () => Iterable<HarvestChunk> = () => [];
  private ray: RAPIER.Ray;
  private candidates = 0;
  private population = 0;
  private collect(chunk: HarvestChunk): void {
    this.meshes.length = 0;
    for (const mesh of chunk.resourceMeshes) {
      this.meshes.push(mesh);
      this.owners.set(mesh, chunk);
      this.population += mesh.count;
    }
    if (chunk.raycastResources)
      this.candidates += chunk.raycastResources(this.raycaster, this.hits);
    else {
      this.raycaster.intersectObjects(this.meshes, false, this.hits);
      for (const mesh of this.meshes) this.candidates += mesh.count;
    }
  }
  constructor(
    private camera: THREE.PerspectiveCamera,
    private physics: PhysicsWorld,
    private terrainPhysics: Pick<TerrainPhysicsManager, "resourceForCollider">,
    private chunks: ReadonlyMap<string, TerrainChunk>,
    private chunkSize: () => number,
  ) {
    this.raycaster.far = this.reach;
    this.ray = new RAPIER.Ray(camera.position, this.direction);
  }
  clear(): void {
    this.target = null;
    this.hits.length = 0;
    this.meshes.length = 0;
    this.owners.clear();
  }
  update(exclude: RAPIER.Collider): void {
    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(this.direction);
    this.raycaster.set(this.camera.position, this.direction);
    this.meshes.length = 0;
    this.owners.clear();
    this.hits.length = 0;
    const size = this.chunkSize(),
      radius = 18; // Includes wide canopies crossing a chunk edge.
    for (
      let z = Math.floor((this.camera.position.z - radius) / size);
      z <= Math.floor((this.camera.position.z + radius) / size);
      z++
    ) {
      for (
        let x = Math.floor((this.camera.position.x - radius) / size);
        x <= Math.floor((this.camera.position.x + radius) / size);
        x++
      ) {
        const chunk = this.chunks.get(`${x},${z}`);
        if (!chunk) continue;
        this.collect(chunk);
      }
    }
    for (const chunk of this.extras()) this.collect(chunk);
    this.hits.sort((a, b) => a.distance - b.distance);
    profiler.setCounter("targeting.raycastCandidates", this.candidates);
    profiler.setCounter("targeting.instancePopulation", this.population);
    this.candidates = this.population = 0;
    const solid = this.physics.world.castRay(
      this.ray,
      this.reach,
      true,
      undefined,
      PLAYER_QUERY,
      exclude,
    );
    const solidResource = solid
      ? this.terrainPhysics.resourceForCollider(solid.collider.handle)
      : undefined;
    this.target = null;
    for (const hit of this.hits) {
      if (hit.instanceId === undefined) continue;
      const chunk = this.owners.get(hit.object),
        resource = chunk?.resolveInstance(hit.object, hit.instanceId);
      if (!resource || !chunk) continue;
      // Conservative trunk colliders may be slightly wider than the visual trunk.
      if (
        solid &&
        solidResource !== resource.id &&
        solid.timeOfImpact + 0.035 < hit.distance
      )
        continue;
      this.point.copy(hit.point);
      this.target = {
        resource,
        chunk,
        distance: hit.distance,
        point: this.point,
      };
      break;
    }
    // Drop references to chunks immediately; streaming may evict them before next query.
    this.meshes.length = 0;
    this.owners.clear();
    this.hits.length = 0;
  }
}
