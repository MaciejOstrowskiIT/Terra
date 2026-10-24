import RAPIER from "@dimforge/rapier3d-compat";
import type { Vector3 } from "three/webgpu";
import { groups, Layers, type PhysicsWorld } from "./PhysicsWorld";
import type { ChunkData, WorldConfig } from "../world/types";
import { isHarvestable, resourceId } from "../resources/ResourceIdentity";
import { terrainColliderTiles } from "./TerrainColliderGeometry";
import type { StreamingBudget } from "../core/StreamingBudget";

export interface TerrainPhysicsOptions {
  /** Client-only opt-in; undefined preserves synchronous authoritative loading. */
  activationBudgetMs?: number;
  streamingBudget?: StreamingBudget;
}

interface Entry {
  data: ChunkData;
  x: number;
  z: number;
  colliders: RAPIER.Collider[];
  ready: boolean;
  work: Generator<void> | null;
}
/** Stores exact render buffers. Only a 3×3 neighborhood needs active collision. */
export class TerrainPhysicsManager {
  private entries = new Map<string, Entry>();
  private center = "";
  private pending = new Set<Entry>();
  readonly diagnostics = { queued: 0, sliceMs: 0, created: 0, completed: 0 };
  private localRadius = 1;
  /** Client opt-in; server updateMany retains its existing per-player safety neighborhoods. */
  setLocalSimulationDistance(distance: number): void {
    const radius = distance > 192 ? 2 : 1;
    if (radius !== this.localRadius) {
      this.localRadius = radius;
      this.center = "";
    }
  }
  private focusX = 0;
  private focusZ = 0;
  private focuses: readonly { x: number; z: number }[] = [{ x: 0, z: 0 }];
  private wanted(x: number, z: number): boolean {
    return this.focuses.some(
      (p) =>
        Math.abs(x - p.x) <= this.localRadius &&
        Math.abs(z - p.z) <= this.localRadius,
    );
  }
  private resourceColliders = new Map<
    string,
    { collider: RAPIER.Collider; entry: Entry }
  >();
  private colliderResources = new Map<number, string>();
  constructor(
    readonly physics: PhysicsWorld,
    private config: WorldConfig,
    private isRemoved: (id: string) => boolean = () => false,
    private options: TerrainPhysicsOptions = {},
  ) {
    if (
      options.activationBudgetMs !== undefined &&
      (!Number.isFinite(options.activationBudgetMs) ||
        options.activationBudgetMs < 0)
    )
      throw new Error("Invalid terrain collision activation budget");
  }
  externalResource: (handle: number) => string | undefined = () => undefined;
  removeExternalResource: (id: string) => void = () => {};
  resourceForCollider(handle: number): string | undefined {
    return this.colliderResources.get(handle) ?? this.externalResource(handle);
  }
  removeResource(id: string): void {
    const item = this.resourceColliders.get(id);
    if (!item) {
      this.removeExternalResource(id);
      return;
    }
    this.colliderResources.delete(item.collider.handle);
    this.resourceColliders.delete(id);
    const index = item.entry.colliders.indexOf(item.collider);
    if (index >= 0) item.entry.colliders.splice(index, 1);
    this.physics.world.removeCollider(item.collider, false);
  }
  add(key: string, data: ChunkData, x: number, z: number): void {
    // Surface cuts/replacements must not leave the player without collision.
    const replacingReady = this.entries.get(key)?.ready ?? false;
    this.remove(key);
    const entry: Entry = {
      data,
      x,
      z,
      colliders: [],
      ready: false,
      work: null,
    };
    this.entries.set(key, entry);
    if (this.wanted(x, z)) this.activate(entry, replacingReady);
  }
  remove(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.deactivate(entry);
    this.entries.delete(key);
  }
  update(position: Pick<Vector3, "x" | "z">): void {
    const x = Math.floor(position.x / this.config.chunkSize);
    const z = Math.floor(position.z / this.config.chunkSize);
    // The client calls this every render frame. Reconcile only on a chunk or
    // radius change; updateMany keeps the server's union of player focuses.
    if (
      this.center &&
      this.focuses.length === 1 &&
      x === this.focusX &&
      z === this.focusZ
    ) {
      this.processPending();
      return;
    }
    this.updateMany([position]);
    this.processPending();
  }
  /** Union of collision neighbourhoods; a second player must never unload the
   * first player's ground. The single-player adapter calls this with one focus. */
  updateMany(positions: readonly Pick<Vector3, "x" | "z">[]): void {
    const focuses = positions.map((p) => ({
      x: Math.floor(p.x / this.config.chunkSize),
      z: Math.floor(p.z / this.config.chunkSize),
    }));
    const key = focuses
      .map((p) => `${p.x},${p.z}`)
      .sort()
      .join(";");
    if (key === this.center) return;
    this.center = key;
    this.focuses = focuses;
    this.focusX = focuses[0]?.x ?? 0;
    this.focusZ = focuses[0]?.z ?? 0;
    for (const entry of this.entries.values()) {
      if (this.wanted(entry.x, entry.z)) this.activate(entry);
      else this.deactivate(entry);
    }
  }
  hasSupport(x: number, z: number, radius = 0.7): boolean {
    const size = this.config.chunkSize;
    for (
      let cz = Math.floor((z - radius) / size);
      cz <= Math.floor((z + radius) / size);
      cz++
    ) {
      for (
        let cx = Math.floor((x - radius) / size);
        cx <= Math.floor((x + radius) / size);
        cx++
      ) {
        if (!this.entries.get(`${cx},${cz}`)?.ready) return false;
      }
    }
    return true;
  }
  private activate(entry: Entry, immediate = false): void {
    if (entry.ready || entry.work) return;
    entry.work = this.createColliders(entry);
    if (this.options.activationBudgetMs === undefined || immediate) {
      while (!entry.work.next().done) {
        /* synchronous server / safe replacement */
      }
      entry.work = null;
    } else {
      this.pending.add(entry);
      this.diagnostics.queued = this.pending.size;
    }
  }
  private processPending(): void {
    const budget = this.options.activationBudgetMs;
    if (budget === undefined) return;
    this.diagnostics.created = 0;
    if (!this.pending.size) {
      this.diagnostics.sliceMs = 0;
      return;
    }
    const start = performance.now(),
      deadline =
        this.options.streamingBudget?.deadline(budget) ?? start + budget;
    let steps = 0;
    do {
      let nearest: Entry | undefined,
        distance = Infinity;
      for (const entry of this.pending) {
        const d = (entry.x - this.focusX) ** 2 + (entry.z - this.focusZ) ** 2;
        if (d < distance) {
          distance = d;
          nearest = entry;
        }
      }
      if (!nearest) break;
      const before = nearest.colliders.length;
      const done = nearest.work!.next().done;
      this.diagnostics.created += nearest.colliders.length - before;
      if (done) {
        nearest.work = null;
        this.pending.delete(nearest);
        this.diagnostics.completed++;
      }
      steps++;
    } while (steps < 256 && performance.now() < deadline);
    this.diagnostics.queued = this.pending.size;
    this.diagnostics.sliceMs = performance.now() - start;
    this.options.streamingBudget?.charge(start);
  }
  private *createColliders(entry: Entry): Generator<void> {
    const ox = entry.x * this.config.chunkSize,
      oz = entry.z * this.config.chunkSize;
    // Identical vertex/index buffers, including triangle diagonal and heights.
    const meshes =
      this.options.activationBudgetMs === undefined
        ? [entry.data]
        : terrainColliderTiles(entry.data, this.config.chunkSize);
    for (const mesh of meshes) {
      if (!mesh) {
        yield;
        continue;
      }
      entry.colliders.push(
        this.physics.world.createCollider(
          RAPIER.ColliderDesc.trimesh(
            mesh.positions,
            mesh.indices,
            RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
          )
            .setTranslation(ox, 0, oz)
            .setCollisionGroups(groups(Layers.terrain))
            .setFriction(0.8),
        ),
      );
      yield;
    }
    for (const spring of entry.data.riverSprings ?? []) {
      entry.colliders.push(
        this.physics.world.createCollider(
          RAPIER.ColliderDesc.trimesh(
            spring.rocks.positions,
            spring.rocks.indices,
            RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES,
          )
            .setTranslation(ox, 0, oz)
            .setCollisionGroups(groups(Layers.obstacle))
            .setFriction(0.9),
        ),
      );
      yield;
    }
    for (let index = 0; index < entry.data.details.length; index++) {
      // Also bound scans through non-colliding grass/food decorations.
      if (index % 32 === 0) yield;
      const d = entry.data.details[index];
      if (!isHarvestable(d.kind)) continue;
      const id = resourceId(
        this.config.seed,
        d.kind,
        entry.x,
        entry.z,
        d.spawnIndex ?? index,
        this.config.chunkSize,
        this.config.generatorVersion ?? 1,
      );
      if (this.isRemoved(id)) continue;
      const sy = d.scale * (0.8 + d.tint * 0.4);
      let collider: RAPIER.Collider | undefined;
      if (d.kind === "tree" && d.decoration === "log") {
        const half = Math.SQRT1_2,
          s = Math.sin(d.rotation / 2),
          c = Math.cos(d.rotation / 2);
        collider = this.physics.world.createCollider(
          RAPIER.ColliderDesc.cylinder(
            2.5 * d.scale,
            0.5 * Math.max(sy, d.scale),
          )
            .setRotation({ x: s * half, y: s * half, z: c * half, w: c * half })
            .setTranslation(ox + d.x, d.y + 0.45 * sy, oz + d.z)
            .setCollisionGroups(groups(Layers.obstacle)),
        );
      } else if (d.kind === "tree") {
        collider = this.physics.world.createCollider(
          RAPIER.ColliderDesc.cylinder(2.5 * sy, 0.65 * d.scale)
            .setTranslation(ox + d.x, d.y + 2.4 * sy, oz + d.z)
            .setCollisionGroups(groups(Layers.obstacle)),
        );
      } else if (d.kind === "rock") {
        // Convex hull of the same primitive with the rendered scale/rotation.
        const vertices = this.rockVertices(
          d.scale,
          sy,
          d.rotation,
          d.tint * 0.5,
        );
        const desc = RAPIER.ColliderDesc.convexHull(vertices);
        if (desc)
          collider = this.physics.world.createCollider(
            desc
              .setTranslation(ox + d.x, d.y, oz + d.z)
              .setCollisionGroups(groups(Layers.obstacle)),
          );
      }
      if (collider) {
        entry.colliders.push(collider);
        this.resourceColliders.set(id, { collider, entry });
        this.colliderResources.set(collider.handle, id);
      }
      yield;
    }
    entry.ready = true;
  }
  private rockVertices(
    scale: number,
    sy: number,
    yaw: number,
    roll: number,
  ): Float32Array {
    // Icosahedron vertices, matching radius 1.8 then scale(1.3, .8, 1).
    const t = (1 + Math.sqrt(5)) / 2,
      norm = 1.8 / Math.hypot(1, t);
    const source = [
      -1,
      t,
      0,
      1,
      t,
      0,
      -1,
      -t,
      0,
      1,
      -t,
      0,
      0,
      -1,
      t,
      0,
      1,
      t,
      0,
      -1,
      -t,
      0,
      1,
      -t,
      t,
      0,
      -1,
      t,
      0,
      1,
      -t,
      0,
      -1,
      -t,
      0,
      1,
    ];
    const result = new Float32Array(source.length),
      cr = Math.cos(roll),
      sr = Math.sin(roll),
      cy = Math.cos(yaw),
      syaw = Math.sin(yaw);
    for (let i = 0; i < source.length; i += 3) {
      const x = source[i] * norm * 1.3 * scale,
        y = source[i + 1] * norm * 0.8 * sy,
        z = source[i + 2] * norm * scale;
      const rx = x * cr - y * sr,
        ry = x * sr + y * cr;
      result.set([rx * cy + z * syaw, ry, -rx * syaw + z * cy], i);
    }
    return result;
  }
  private deactivate(entry: Entry): void {
    this.pending.delete(entry);
    this.diagnostics.queued = this.pending.size;
    entry.work?.return(undefined);
    entry.work = null;
    entry.ready = false;
    entry.colliders.forEach((collider) => {
      const id = this.colliderResources.get(collider.handle);
      if (id) this.resourceColliders.delete(id);
      this.colliderResources.delete(collider.handle);
      this.physics.world.removeCollider(collider, false);
    });
    entry.colliders = [];
  }
  reset(): void {
    for (const entry of this.entries.values()) this.deactivate(entry);
    this.entries.clear();
    this.center = "";
    this.diagnostics.sliceMs = 0;
    this.diagnostics.created = 0;
    this.diagnostics.completed = 0;
  }
  dispose(): void {
    this.reset();
  }
}
