import type { AuthorityDomain } from "./AuthorityDomain";
import type { ServerPlayer } from "./Simulation";
import type { RegionUpdate, WorldDelta } from "../src/network/WorldReplication";
import type { PlacedBuilding } from "../src/building/BuildingTypes";
import type { ResourceMutation } from "../src/persistence/WorldMutationStore";
interface Region {
  revision: number;
  buildings: Map<string, { value: PlacedBuilding; hash: string }>;
  mutations: Map<string, { value: ResourceMutation; hash: string }>;
  journal: RegionUpdate[];
}
export interface RegionSubscription {
  revisions: Map<string, number>;
  initialized: boolean;
}
export const regionSubscription = (): RegionSubscription => ({
  revisions: new Map(),
  initialized: false,
});
/** Public data only. Inventory and station reservations never enter shared regions. */
export class RegionReplication {
  readonly regions = new Map<string, Region>();
  constructor(
    private domain: AuthorityDomain,
    readonly epoch: string,
  ) {}
  refresh(): void {
    const grouped = new Map<
      string,
      { buildings: PlacedBuilding[]; mutations: ResourceMutation[] }
    >();
    const at = (key: string) => {
      if (!grouped.has(key)) grouped.set(key, { buildings: [], mutations: [] });
      return grouped.get(key)!;
    };
    const size = this.domain.sim.config.world.chunkSize;
    for (const b of this.domain.buildings.pieces.values()) {
      const { container: _, ...publicPiece } = b;
      at(
        `b:${Math.floor(b.position[0] / size)},${Math.floor(b.position[2] / size)}`,
      ).buildings.push(structuredClone(publicPiece));
    }
    for (const m of this.domain.mutations.values())
      at(`r:${m.chunkX},${m.chunkZ}`).mutations.push(m);
    for (const key of this.regions.keys()) if (!grouped.has(key)) at(key);
    for (const [key, data] of grouped) {
      let r = this.regions.get(key);
      if (!r) {
        r = {
          revision: 0,
          buildings: new Map(),
          mutations: new Map(),
          journal: [],
        };
        this.regions.set(key, r);
      }
      const delta: RegionUpdate = {
        key,
        baseRevision: r.revision,
        revision: r.revision + 1,
        kind: "delta",
        buildings: [],
        removedBuildings: [],
        mutations: [],
      };
      const live = new Set<string>();
      for (const b of data.buildings) {
        live.add(b.id);
        const hash = JSON.stringify(b);
        if (r.buildings.get(b.id)?.hash !== hash) {
          const value = structuredClone(b);
          r.buildings.set(b.id, { hash, value });
          delta.buildings.push(value);
        }
      }
      for (const id of r.buildings.keys())
        if (!live.has(id)) {
          r.buildings.delete(id);
          delta.removedBuildings.push(id);
        }
      for (const m of data.mutations) {
        const hash = JSON.stringify(m);
        if (r.mutations.get(m.id)?.hash !== hash) {
          const value = { ...m };
          r.mutations.set(m.id, { hash, value });
          delta.mutations.push(value);
        }
      }
      if (
        delta.buildings.length ||
        delta.removedBuildings.length ||
        delta.mutations.length
      ) {
        r.revision++;
        r.journal.push(delta);
        if (r.journal.length > 32) r.journal.shift();
      }
    }
  }
  packet(
    actor: ServerPlayer,
    sub: RegionSubscription,
    reset = false,
  ): WorldDelta {
    const p = actor.controller.position,
      size = this.domain.sim.config.world.chunkSize;
    const packet: WorldDelta = {
      epoch: this.epoch,
      reset: reset || !sub.initialized,
      updates: [],
      removed: [],
    };
    if (packet.reset) sub.revisions.clear();
    const wanted = new Set<string>();
    // Resources include all client render chunks, even beyond dynamic entity AOI.
    const radii: { prefix: string; radius: number }[] = [
      { prefix: "b", radius: this.domain.sim.config.LANDMARK_RADIUS },
      { prefix: "r", radius: size * 8 },
    ];
    const candidates: { key: string; distance: number }[] = [];
    for (const { prefix, radius } of radii) {
      const leave = radius + size * 0.5;
      for (
        let cz = Math.floor((p.z - leave) / size);
        cz <= Math.floor((p.z + leave) / size);
        cz++
      )
        for (
          let cx = Math.floor((p.x - leave) / size);
          cx <= Math.floor((p.x + leave) / size);
          cx++
        ) {
          const key = `${prefix}:${cx},${cz}`;
          const distance = Math.hypot(
            Math.max(cx * size - p.x, 0, p.x - (cx + 1) * size),
            Math.max(cz * size - p.z, 0, p.z - (cz + 1) * size),
          );
          if (distance <= (sub.revisions.has(key) ? leave : radius)) {
            wanted.add(key);
            candidates.push({ key, distance });
          }
        }
    }
    candidates.sort((a, b) => a.distance - b.distance);
    for (const { key } of candidates) {
      const r = this.regions.get(key),
        revision = r?.revision ?? 0,
        old = sub.revisions.get(key);
      if (old === revision) continue;
      if (revision === 0) {
        sub.revisions.set(key, 0);
        continue;
      }
      if (
        old !== undefined &&
        old > 0 &&
        r &&
        r.journal.some((d) => d.baseRevision === old)
      ) {
        const updates = r.journal.filter((d) => d.revision > old);
        packet.updates.push(...updates);
      } else
        packet.updates.push({
          key,
          kind: "snapshot",
          baseRevision: 0,
          revision,
          buildings: r ? [...r.buildings.values()].map((v) => v.value) : [],
          removedBuildings: [],
          mutations: r ? [...r.mutations.values()].map((v) => v.value) : [],
        });
      sub.revisions.set(key, revision);
    }
    for (const key of sub.revisions.keys())
      if (!wanted.has(key)) {
        packet.removed.push(key);
        sub.revisions.delete(key);
      }
    sub.initialized = true;
    return packet;
  }
}
