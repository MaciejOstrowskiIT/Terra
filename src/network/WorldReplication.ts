import type { PlacedBuilding } from "../building/BuildingTypes";
import type { ResourceMutation } from "../persistence/WorldMutationStore";
import type { NearbyWorld } from "./GameplayState";
import type { WeatherSave } from "../weather/WeatherState";

export interface RegionUpdate {
  key: string;
  revision: number;
  baseRevision: number;
  kind: "snapshot" | "delta";
  buildings: PlacedBuilding[];
  removedBuildings: string[];
  mutations: ResourceMutation[];
}
export interface WorldDelta {
  epoch: string;
  reset: boolean;
  updates: RegionUpdate[];
  removed: string[];
}
export interface WorldContext {
  technology: NearbyWorld["technology"];
  containers: {
    id: string;
    container: NonNullable<PlacedBuilding["container"]>;
  }[];
  fishing: NearbyWorld["fishing"];
  elapsed: number;
  weatherTime: number;
  weather: WeatherSave;
}
/** Revisions protect AOI re-entry and reconnect from stale queued region data. */
export class ClientRegionCache {
  readonly regions = new Map<
    string,
    {
      revision: number;
      buildings: Map<string, PlacedBuilding>;
      mutations: Map<string, ResourceMutation>;
    }
  >();
  private epoch = "";
  apply(packet: WorldDelta): boolean {
    if (packet.reset || packet.epoch !== this.epoch) {
      this.regions.clear();
      this.epoch = packet.epoch;
    }
    for (const key of packet.removed) this.regions.delete(key);
    let valid = true;
    for (const update of packet.updates) {
      let region = this.regions.get(update.key);
      if (region && update.revision <= region.revision) continue;
      if (update.kind === "delta" && region?.revision !== update.baseRevision) {
        valid = false;
        continue;
      }
      if (update.kind === "snapshot") {
        region = { revision: 0, buildings: new Map(), mutations: new Map() };
        this.regions.set(update.key, region);
      }
      if (!region) {
        valid = false;
        continue;
      }
      for (const id of update.removedBuildings) region.buildings.delete(id);
      for (const b of update.buildings) region.buildings.set(b.id, b);
      for (const m of update.mutations) region.mutations.set(m.id, m);
      region.revision = update.revision;
    }
    return valid;
  }
  project(context: WorldContext, animals: NearbyWorld["animals"]): NearbyWorld {
    const containers = new Map(
      context.containers.map((c) => [c.id, c.container]),
    );
    return {
      buildings: {
        nextId: 1,
        pieces: [...this.regions.values()].flatMap((r) =>
          [...r.buildings.values()].map((b) => ({
            ...b,
            container: containers.get(b.id),
          })),
        ),
      },
      mutations: [...this.regions.values()].flatMap((r) => [
        ...r.mutations.values(),
      ]),
      technology: context.technology,
      animals,
      fishing: context.fishing,
      elapsed: context.elapsed,
      weatherTime: context.weatherTime,
    };
  }
}
