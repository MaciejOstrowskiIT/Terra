import { AnimalSpatialIndex } from "./AnimalSpatialIndex";
import { animalRegistry, type Species } from "./AnimalRegistry";
import type { Vec3 } from "../building/BuildingRegistry";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import { addToDraft } from "../inventory/InventoryService";
import { ITEMS } from "../items/ItemRegistry";
export interface AnimalRecord {
  id: string;
  species: Species;
  origin: Vec3;
  position: Vec3;
  health: number;
  dead: boolean;
  harvested: boolean;
  respawnAt: number;
  carcassUntil: number;
  generation: number;
  debug?: boolean;
}
export const animalCarcassId = (r: AnimalRecord): string =>
  `${r.id}:carcass:${r.generation}`;
export interface WildlifeState {
  records: AnimalRecord[];
  nextDebugId: number;
}
export class WildlifeService {
  readonly records = new Map<string, AnimalRecord>();
  readonly spatial = new AnimalSpatialIndex<AnimalRecord>();
  seed = "";
  nextDebugId = 1;
  revision = 0;
  constructor(private store: Pick<WorldMutationStore, "generation" | "inventory" | "survival" | "selectedSlot" | "ready" | "lastError">) {}
  snapshot(): WildlifeState {
    return {
      records: [...this.records.values()].map((r) => structuredClone(r)),
      nextDebugId: this.nextDebugId,
    };
  }
  restore(raw: unknown, seed: string): void {
    this.seed = seed;
    this.records.clear();
    this.spatial.clear();
    this.nextDebugId = 1;
    this.revision++;
    const state = raw as Partial<WildlifeState> | null;
    if (!state || !Array.isArray(state.records)) return;
    const vector = (p: unknown): p is Vec3 =>
      Array.isArray(p) &&
      p.length === 3 &&
      p.every(
        (n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e8,
      );
    const finite = (n: unknown, def = 0) =>
      typeof n === "number" && Number.isFinite(n)
        ? Math.max(0, Math.min(1e12, n))
        : def;
    for (const r of state.records.slice(0, 100000)) {
      const d = r && animalRegistry.get(r.species);
      if (
        !d ||
        typeof r.id !== "string" ||
        !r.id.startsWith(
          `a${this.store.generation.version}:${encodeURIComponent(seed)}:`,
        ) ||
        this.records.has(r.id) ||
        !vector(r.origin) ||
        !vector(r.position)
      )
        continue;
      const dead = r.dead === true || r.health === 0;
      this.records.set(r.id, {
        id: r.id,
        species: d.id,
        origin: [...r.origin],
        position: [...r.position],
        health: dead
          ? 0
          : Math.min(d.health, Math.max(1, finite(r.health, d.health))),
        dead,
        harvested: r.harvested === true,
        respawnAt: finite(r.respawnAt),
        carcassUntil: finite(r.carcassUntil),
        generation: Math.floor(finite(r.generation)),
        debug: r.debug === true,
      });
    }
    this.spatial.rebuild(this.records.values());
    if (Number.isSafeInteger(state.nextDebugId) && state.nextDebugId! > 0)
      this.nextDebugId = state.nextDebugId!;
    for (const r of this.records.values())
      if (r.debug)
        this.nextDebugId = Math.max(
          this.nextDebugId,
          Number(r.id.split(":").at(-1)) + 1 || 1,
        );
  }
  ensure(
    id: string,
    species: Species,
    position: Vec3,
    debug = false,
  ): AnimalRecord {
    let r = this.records.get(id);
    const d = animalRegistry.get(species)!;
    if (!r) {
      r = {
        id,
        species,
        origin: [...position],
        position: [...position],
        health: d.health,
        dead: false,
        harvested: false,
        respawnAt: 0,
        carcassUntil: 0,
        generation: 0,
        debug,
      };
      this.records.set(id, r);
    } else if (
      r.dead &&
      r.respawnAt <= this.store.survival.state.elapsed &&
      !r.debug
    ) {
      r.health = d.health;
      r.dead = false;
      r.harvested = false;
      r.position = [...r.origin];
      r.generation++;
      this.revision++;
    }
    this.spatial.update(r);
    return r;
  }
  available(r: AnimalRecord): boolean {
    return (
      !r.dead ||
      (!r.harvested && r.carcassUntil > this.store.survival.state.elapsed)
    );
  }
  damage(id: string, damage: number, toolUid?: string): boolean {
    const r = this.records.get(id);
    if (
      !r ||
      r.dead ||
      !Number.isFinite(damage) ||
      damage <= 0 ||
      !this.store.ready ||
      this.store.lastError
    )
      return false;
    if (toolUid) {
      if (
        !this.store.inventory.atomic((d) => {
          const i = 30 + this.store.selectedSlot,
            a = d.slots[i];
          if (
            !a ||
            a.uid !== toolUid ||
            a.durability === undefined ||
            this.store.inventory.isLocked(i)
          )
            return false;
          a.durability -= ITEMS[a.itemId].equipment?.wearPerHit ?? 1;
          if (a.durability <= 0) d.slots[i] = null;
          return true;
        }, false).ok
      )
        return false;
    }
    r.health = Math.max(0, r.health - damage);
    if (!r.health) {
      const def = animalRegistry.get(r.species)!;
      r.dead = true;
      r.harvested = false;
      r.respawnAt = this.store.survival.state.elapsed + def.respawn;
      r.carcassUntil = this.store.survival.state.elapsed + def.carcassLifetime;
    }
    this.revision++;
    this.store.survival.onChange(true);
    return true;
  }
  harvest(id: string, expectedCarcassId: string): boolean {
    const r = this.records.get(id);
    if (
      !r ||
      expectedCarcassId !== animalCarcassId(r) ||
      !r.dead ||
      !this.available(r) ||
      !this.store.survival.canAct()
    )
      return false;
    const loot = animalRegistry.get(r.species)!.loot;
    if (
      !this.store.inventory.atomic(
        (d) =>
          Object.entries(loot).every(
            ([id, n]) =>
              addToDraft(d, id, n, undefined, this.store.inventory.isLocked) ===
              0,
          ),
        false,
      ).ok
    ) {
      this.store.survival.onMessage(
        "Pack full. Make room for the complete carcass harvest.",
      );
      return false;
    }
    r.harvested = true;
    this.revision++;
    this.store.survival.onChange(true);
    this.store.survival.onMessage(
      "Carcass harvested. Meat and hide added to your pack.",
    );
    return true;
  }
}
