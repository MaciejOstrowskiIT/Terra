import { VehicleStore, type VehicleSave } from "../vehicles/VehicleStore";
import {
  StationService,
  type TechnologyState,
} from "../crafting/StationService";
import {
  ProgressionService,
  type ProgressionState,
} from "../progression/ProgressionService";
import {
  deriveAttributes,
  applyAttributes,
} from "../progression/CharacterAttributes";
import { resourceXP, craftXP } from "../progression/ProgressionGameplay";
import { restoreUnderground } from "../underground/UndergroundState";
import { modSession } from "../mods/ModSession";
import { modHooks } from "../mods/ModHooks";
import type { ModSave } from "../mods/ModTypes";
import type { UndergroundState } from "../underground/CaveTypes";
import { WeatherSimulation } from "../weather/WeatherSimulation";
import type { WeatherSave } from "../weather/WeatherState";
import { inferLegacyGeneration } from "../world/LegacyWorldSafety";
import {
  generationMetadata,
  readGenerationMetadata,
  type WorldGenerationMetadata,
} from "../world/GenerationMetadata";
import { defaultConfig, type WorldConfig } from "../world/types";
import {
  defaultCombatSettings,
  type CombatSettings,
} from "../combat/CombatTypes";
import {
  WildlifeService,
  type WildlifeState,
} from "../wildlife/WildlifeService";
import {
  SurvivalService,
  type SurvivalState,
} from "../survival/SurvivalService";
import { developerLoadout, ITEMS } from "../items/ItemDefinitions";
import type { MaterialKind, ResourceKind } from "../resources/ResourceIdentity";
import {
  InventoryService,
  addToDraft,
  emptyInventory,
  type InventoryState,
} from "../inventory/InventoryService";
import { migrateInventory } from "../inventory/InventoryPersistence";
import {
  CraftingService,
  emptyCrafting,
  type CraftingState,
} from "../crafting/CraftingService";
import { BuildingService } from "../building/BuildingService";
import { emptyBuildings, type BuildingState } from "../building/BuildingTypes";
export const SAVE_VERSION = 12;
export interface ResourceMutation {
  id: string;
  kind: ResourceKind;
  chunkX: number;
  chunkZ: number;
  health: number;
  maxHealth: number;
  removed: boolean;
  awarded: number;
  totalYield: number;
}
export interface WorldSave {
  vehicles?: VehicleSave;
  progression?: ProgressionState;
  water?: import("../fishing/FishingService").FishingProgress;
  version: 12;
  technology?: TechnologyState;
  mods?: ModSave;
  underground?: UndergroundState;
  weather?: WeatherSave;
  generation?: WorldGenerationMetadata;
  playerPosition?: [number, number, number];
  combat?: CombatSettings;
  wildlife?: WildlifeState;
  survival?: SurvivalState;
  seed: string;
  mutations: ResourceMutation[];
  inventory: InventoryState;
  crafting: CraftingState;
  buildings: BuildingState;
  selectedSlot: number;
}
/** Replace this adapter for a server-authoritative mutation service later. */
export interface MutationRepository {
  load(seed: string): Promise<unknown>;
  save(data: WorldSave): Promise<void>;
  delete(seed: string): Promise<void>;
  close(): void;
}
export class IndexedDBMutationRepository implements MutationRepository {
  private constructor(private db: IDBDatabase) {}
  static open(
    name = "terra-world-mutations",
  ): Promise<IndexedDBMutationRepository> {
    return new Promise((resolve, reject) => {
      let blocked = false;
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("worlds"))
          request.result.createObjectStore("worlds", { keyPath: "seed" });
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        blocked = true;
        reject(
          new Error(
            "IndexedDB upgrade is blocked. Close older Terra tabs and reload.",
          ),
        );
      };
      request.onsuccess = () => {
        if (blocked) {
          request.result.close();
          return;
        }
        request.result.onversionchange = () => request.result.close();
        resolve(new IndexedDBMutationRepository(request.result));
      };
    });
  }
  load(seed: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction("worlds", "readonly"),
        request = tx.objectStore("worlds").get(seed);
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  save(data: WorldSave): Promise<void> {
    return this.write((store) => store.put(data));
  }
  delete(seed: string): Promise<void> {
    return this.write((store) => store.delete(seed));
  }
  private write(
    operation: (store: IDBObjectStore) => IDBRequest,
  ): Promise<void> {
    // Start the transaction synchronously, including on pagehide; no render-thread await.
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction("worlds", "readwrite");
      operation(tx.objectStore("worlds"));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  close(): void {
    this.db.close();
  }
}
const emptySave = (seed: string): WorldSave => ({
  version: SAVE_VERSION,
  mods: modSession.restore(undefined, false),
  seed,
  mutations: [],
  inventory: emptyInventory(),
  crafting: emptyCrafting(),
  buildings: emptyBuildings(),
  selectedSlot: 0,
  generation: generationMetadata(),
});
const quantity = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(1e12, Math.max(0, Math.floor(value)))
    : 0;
export function readSave(
  raw: unknown,
  seed: string,
  newConfig: WorldConfig = defaultConfig,
): {
  data: WorldSave;
  incompatible: boolean;
  migrated: boolean;
} {
  if (raw == null)
    return {
      data: { ...emptySave(seed), generation: generationMetadata(newConfig) },
      incompatible: false,
      migrated: false,
    };
  const value = raw as Partial<Omit<WorldSave, "version">> & {
    version?: number;
  };
  if (
    typeof raw !== "object" ||
    ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].includes(
      value.version as number,
    ) ||
    value.seed !== seed
  )
    return { data: emptySave(seed), incompatible: true, migrated: false };
  const data = emptySave(seed);
  data.vehicles = value.vehicles;
  data.progression = value.progression;
  data.water = {
    castSequence: quantity(value.water?.castSequence),
    catches: quantity(value.water?.catches),
  };
  // Check before inventory/crafting sanitation can discard IDs from a missing mod.
  data.mods = modSession.restore(value.mods, true);
  data.generation =
    value.version! >= 7
      ? readGenerationMetadata(value.generation)
      : inferLegacyGeneration(raw);
  if (
    Array.isArray(value.playerPosition) &&
    value.playerPosition.length === 3 &&
    value.playerPosition.every((n) => Number.isFinite(n) && Math.abs(n) < 1e8)
  )
    data.playerPosition = [...value.playerPosition];
  if (value.version! >= 8) data.weather = value.weather;
  if (value.version! >= 9) data.underground = value.underground;
  data.technology = value.technology;
  data.inventory = migrateInventory(raw);
  data.selectedSlot = Math.min(5, quantity(value.selectedSlot));
  if (value.version! >= 2) data.crafting = value.crafting ?? emptyCrafting();
  if (value.version! >= 3) data.buildings = value.buildings ?? emptyBuildings();
  if (value.version! >= 4) data.survival = value.survival;
  else if (data.crafting.jobs?.length) {
    const first = data.crafting.jobs[0];
    const shift = Math.min(Date.now(), first.startedAt);
    data.crafting = {
      ...data.crafting,
      jobs: data.crafting.jobs.map((j) => ({
        ...j,
        startedAt: j.startedAt - shift,
        finishAt: j.finishAt - shift,
      })),
    };
  }
  if (value.version! >= 5) data.wildlife = value.wildlife;
  if (value.version! >= 6) data.combat = value.combat;
  if (Array.isArray(value.mutations))
    for (const entry of value.mutations) {
      if (
        !entry ||
        typeof entry.id !== "string" ||
        !entry.id.startsWith(
          `r${data.generation!.version}:${encodeURIComponent(seed)}:`,
        ) ||
        !["tree", "rock", "bush"].includes(entry.kind)
      )
        continue;
      if (
        ![
          entry.health,
          entry.maxHealth,
          entry.awarded,
          entry.totalYield,
          entry.chunkX,
          entry.chunkZ,
        ].every(Number.isFinite) ||
        entry.maxHealth <= 0 ||
        entry.totalYield < 0
      )
        continue;
      const health = Math.max(0, Math.min(entry.maxHealth, entry.health));
      data.mutations.push({
        ...entry,
        health,
        removed: entry.removed === true || health === 0,
        awarded: Math.min(quantity(entry.totalYield), quantity(entry.awarded)),
        totalYield: quantity(entry.totalYield),
      });
    }
  return {
    data,
    incompatible: false,
    migrated: value.version !== SAVE_VERSION,
  };
}
/** One atomic IndexedDB record owns world mutations, all item instances and jobs. */
export class WorldMutationStore {
  readonly vehicles = new VehicleStore();
  readonly progression = new ProgressionService();
  readonly characterId: string = "single-player";
  private attributeKey = "";
  get attributes() {
    this.refreshAttributes();
    return this.cachedAttributes!;
  }
  private cachedAttributes: ReturnType<typeof deriveAttributes> | undefined;
  refreshAttributes(): void {
    const key = `${this.progression.revision}:${this.inventory.revision}:${this.selectedSlot}`;
    if (key === this.attributeKey) return;
    this.attributeKey = key;
    this.cachedAttributes = deriveAttributes(
      this.progression,
      this.inventory,
      this.selectedSlot,
    );
    applyAttributes(this.survival.stats, this.cachedAttributes);
  }
  resolveProgression = (_owner: string): ProgressionService | undefined =>
    this.progression;
  private mods: ModSave = modSession.restore(undefined, false);
  underground: UndergroundState = restoreUnderground(
    undefined,
    emptyBuildings(),
  );
  readonly weather = new WeatherSimulation();
  playerPosition: [number, number, number] | undefined;
  generation = generationMetadata();
  water = { castSequence: 0, catches: 0 };
  readonly combatSettings = { ...defaultCombatSettings };
  seed = "";
  readonly mutations = new Map<string, ResourceMutation>();
  readonly inventory = new InventoryService();
  readonly crafting: CraftingService = new CraftingService(
    this.inventory,
    (): number => this.survival.clockMs,
  );
  readonly buildings = new BuildingService(this.inventory);
  readonly survival: SurvivalService = new SurvivalService(
    this.inventory,
    this.buildings,
    this.crafting,
  );
  readonly stations = new StationService(this);
  readonly wildlife: WildlifeService = new WildlifeService(this);
  selectedSlot = 0;
  ready = false;
  notice = "";
  lastError = "";
  revision = 0;
  private inventoryListeners = new Set<() => void>();
  private inventoryStamp = "";
  /** Inventory presentation changes, independent of world/weather/save revisions. */
  subscribeInventory = (listener: () => void): (() => void) => {
    this.inventoryListeners.add(listener);
    return () => {
      this.inventoryListeners.delete(listener);
    };
  };
  /** Publish after a complete authoritative restore, never halfway through it. */
  notifyInventory(): void {
    if (this.disposed) return;
    const stamp = `${this.seed}:${this.inventory.revision}:${this.crafting.revision}:${this.progression.revision}:${this.selectedSlot}:${this.ready}:${this.lastError}:${this.survival.dead}`;
    if (stamp === this.inventoryStamp) return;
    this.inventoryStamp = stamp;
    for (const listener of this.inventoryListeners) listener();
  }
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> | null = null;
  private loadEpoch = 0;
  private disposed = false;
  private resourceRevision = -1;
  private resourceTotals: Record<"wood" | "stone" | "fiber", number> = {
    wood: 0,
    stone: 0,
    fiber: 0,
  };
  constructor(
    private repository: MutationRepository,
    private saveDelay = 200,
  ) {
    this.progression.onChange = () => {
      this.refreshAttributes();
      this.changed();
    };
    this.crafting.speed = () => this.attributes.crafting;
    this.crafting.owner = () => this.characterId;
    this.crafting.onCommitted = (job, recipe) =>
      craftXP(
        this.progression,
        job,
        recipe,
        "hand",
        this.survival.state.realElapsed,
      );
    this.vehicles.onChange = () => this.survival.onChange();
    this.buildings.vehiclePlacement = { validate: () => ({ ok: this.vehicles.records.size < 128 }), commit: p => this.vehicles.create(p) };
    this.buildings.onPlaced = (b) =>
      !b.testBuilt &&
      this.progression.built(b.position, b.id, this.survival.state.realElapsed);
    this.survival.onCooked = (source, amount) =>
      this.progression.award(
        "cooking",
        amount * 15,
        source,
        this.survival.state.realElapsed,
      );
    this.survival.onForaged = (source) =>
      this.progression.award(
        "foraging",
        15,
        source,
        this.survival.state.realElapsed,
      );
    this.survival.canAct = () =>
      this.ready && !this.lastError && !this.survival.dead;
    this.crafting.canCraft = () =>
      this.ready && !this.lastError && !this.survival.dead;
    this.survival.onChange = (critical = false) => {
      this.refreshAttributes();
      this.changed();
      if (critical) void this.flush().catch(() => {});
    };
    this.inventory.onChange = () => {
      this.refreshAttributes();
      this.changed();
    };
    this.crafting.onChange = () => {
      this.changed();
      void this.flush().catch(() => {});
    };
    this.buildings.canEdit = () =>
      this.ready && !this.lastError && !this.survival.dead;
    this.buildings.onChange = () => {
      this.changed();
      void this.flush().catch(() => {});
    };
  }
  get resources(): Record<"wood" | "stone" | "fiber", number> {
    if (this.resourceRevision !== this.inventory.revision) {
      this.resourceRevision = this.inventory.revision;
      this.resourceTotals = {
        wood: this.inventory.count("wood"),
        stone: this.inventory.count("stone"),
        fiber: this.inventory.count("fiber"),
      };
    }
    return { ...this.resourceTotals };
  }
  get loadout(): (string | null)[] {
    return Array.from(
      { length: 6 },
      (_, i) => this.inventory.get(30 + i)?.itemId ?? null,
    );
  }
  get status(): string {
    return this.lastError
      ? "Save failed"
      : this.saving || this.dirty
        ? "Saving…"
        : "Progress saved";
  }
  isRemoved(id: string): boolean {
    return this.mutations.get(id)?.removed === true;
  }
  get(id: string): ResourceMutation | undefined {
    return this.mutations.get(id);
  }
  async loadSeed(
    seed: string,
    newConfig: WorldConfig = defaultConfig,
  ): Promise<boolean> {
    const generation = ++this.loadEpoch;
    this.survival.onChange();
    modSession.unbind(this);
    this.ready = false;
    this.notifyInventory();
    await this.flush();
    const raw = await this.repository.load(seed);
    const result = readSave(raw, seed, newConfig);
    if (result.incompatible)
      throw new Error(
        "Unsupported world save. Refusing to overwrite the existing world.",
      );
    if (generation !== this.loadEpoch || this.disposed) return false;
    this.generation = result.data.generation!;
    this.water = result.data.water ?? { castSequence: 0, catches: 0 };
    this.playerPosition = result.data.playerPosition;
    this.survival.generationVersion = this.generation.version;
    this.seed = seed;
    this.buildings.freeBuild = false;
    this.mutations.clear();
    for (const m of result.data.mutations) this.mutations.set(m.id, m);
    this.inventory.restore(result.data.inventory);
    this.selectedSlot = result.data.selectedSlot;
    this.progression.restore(result.data.progression);
    this.refreshAttributes();
    this.buildings.restore(result.data.buildings, seed);
    this.vehicles.restore(result.data.vehicles, seed);
    this.buildings.reserveIdentifiers(this.vehicles.records.keys());
    this.underground = restoreUnderground(
      result.data.underground,
      this.buildings.snapshot(),
    );
    this.survival.restore(result.data.survival, seed);
    this.weather.restore(
      result.data.weather,
      seed,
      this.generation.version,
      this.survival.state.realElapsed,
    );
    this.crafting.restore(result.data.crafting);
    this.stations.restore(result.data.technology);
    this.wildlife.restore(result.data.wildlife, seed);
    Object.assign(this.combatSettings, defaultCombatSettings);
    for (const key of ["cameraShake", "floatingNumbers"] as const)
      if (typeof result.data.combat?.[key] === "boolean")
        this.combatSettings[key] = result.data.combat[key];
    this.selectedSlot = result.data.selectedSlot;
    this.notice = result.incompatible
      ? "This save version is incompatible. A fresh local world state was loaded."
      : result.migrated
        ? "Your supplies and world progress were upgraded while keeping their original terrain generator. Offline world time is paused."
        : "";
    if (this.inventory.get(36))
      this.notice =
        "Your carried stack was restored. Open TAB to place it in your pack.";
    this.lastError = "";
    this.ready = true;
    this.mods = result.data.mods!;
    modSession.bind(this, this.mods.state, () => this.changed());
    this.dirty = false;
    this.revision++;
    modHooks.worldLoaded(seed);
    if (result.migrated || raw == null || this.dirty) {
      this.changed();
      await this.flush();
    }
    this.crafting.update();
    this.notifyInventory();
    return true;
  }
  /** Capacity, tool wear, rewards and world damage either all commit or none do. */
  commitHit(
    mutation: ResourceMutation,
    material: MaterialKind,
    reward: number,
    toolUid?: string,
  ): boolean {
    if (this.survival.dead) return false;
    if (
      !this.ready ||
      !mutation.id.startsWith(
        `r${this.generation.version}:${encodeURIComponent(this.seed)}:`,
      )
    )
      throw new Error(
        "Resource mutation belongs to a different or unloaded world.",
      );
    if (!Number.isSafeInteger(reward) || reward < 0) return false;
    const previous = this.mutations.get(mutation.id);
    if (previous?.removed || (previous && mutation.health >= previous.health))
      return false;
    const result = this.inventory.atomic((d) => {
      if (
        reward &&
        addToDraft(d, material, reward, undefined, this.inventory.isLocked) !==
          0
      )
        return false;
      if (toolUid) {
        const a = d.slots[30 + this.selectedSlot];
        if (
          !a ||
          a.uid !== toolUid ||
          a.durability === undefined ||
          this.inventory.isLocked(30 + this.selectedSlot)
        )
          return false;
        a.durability -= ITEMS[a.itemId].equipment?.wearPerHit ?? 1;
        if (a.durability <= 0) d.slots[30 + this.selectedSlot] = null;
      }
      return true;
    }, false);
    if (!result.ok) return false;
    resourceXP(
      this.progression,
      previous,
      mutation,
      this.survival.state.realElapsed,
    );
    this.mutations.set(mutation.id, { ...mutation });
    this.refreshAttributes();
    this.changed();
    void this.flush().catch(() => {});
    return true;
  }
  selectSlot(index: number): void {
    if (
      !this.ready ||
      !Number.isInteger(index) ||
      index < 0 ||
      index > 5 ||
      index === this.selectedSlot
    )
      return;
    this.selectedSlot = index;
    this.refreshAttributes();
    this.changed();
  }
  grantDeveloperLoadout(): void {
    if (!this.ready) return;
    this.inventory.atomic((d) => {
      for (const id of developerLoadout())
        if (
          id &&
          !d.slots.slice(0, 36).some((a) => a?.itemId === id) &&
          addToDraft(
            d,
            id,
            1,
            [31, 32, 33, 0, 1, 2, 3, 4, 5, 30, 34, 35],
            this.inventory.isLocked,
          )
        )
          return false;
      return true;
    });
  }
  private changed(): void {
    if (!this.ready) return;
    this.dirty = true;
    this.revision++;
    this.notifyInventory();
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush().catch(() => {});
    }, this.saveDelay);
  }
  snapshot(): WorldSave {
    return {
      version: SAVE_VERSION,
      vehicles: this.vehicles.snapshot(),
      progression: this.progression.snapshot(),
      water: { ...this.water },
      technology: this.stations.snapshot(),
      mods: structuredClone(this.mods),
      underground: structuredClone(this.underground),
      weather: this.weather.snapshot(),
      generation: structuredClone(this.generation),
      playerPosition: this.playerPosition
        ? [...this.playerPosition]
        : undefined,
      combat: { ...this.combatSettings },
      seed: this.seed,
      mutations: [...this.mutations.values()].map((m) => ({ ...m })),
      inventory: this.inventory.snapshot(),
      crafting: this.crafting.snapshot(),
      buildings: this.buildings.snapshot(),
      survival: this.survival.snapshot(),
      wildlife: this.wildlife.snapshot(),
      selectedSlot: this.selectedSlot,
    };
  }
  async flush(): Promise<void> {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.saving) {
      await this.saving;
      return this.flush();
    }
    if (!this.dirty) return;
    const snapshot = this.snapshot();
    this.dirty = false;
    try {
      this.saving = this.repository.save(snapshot);
      await this.saving;
      this.lastError = "";
    } catch (error) {
      this.dirty = true;
      this.lastError = String(error);
      throw error;
    } finally {
      this.saving = null;
      this.notifyInventory();
    }
  }
  async resetCurrentWorld(): Promise<void> {
    if (!this.ready)
      throw new Error(
        "Wait until the current world save is loaded before resetting.",
      );
    const seed = this.seed,
      generation = ++this.loadEpoch;
    this.ready = false;
    this.notifyInventory();
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    try {
      if (this.saving) await this.saving.catch(() => {});
      // Replace the seed record atomically below; retain the original if the write fails.
      if (generation !== this.loadEpoch) return;
      this.playerPosition = undefined;
      this.water = { castSequence: 0, catches: 0 };
      this.buildings.freeBuild = false;
      this.mods = modSession.restore(undefined, false);
      modSession.bind(this, this.mods.state, () => this.changed());
      this.mutations.clear();
      this.vehicles.restore(undefined, this.seed);
      this.inventory.restore(emptyInventory());
      this.progression.restore(undefined);
      this.refreshAttributes();
      this.crafting.restore(emptyCrafting());
      this.buildings.restore(emptyBuildings(), seed);
      this.underground = restoreUnderground(undefined, emptyBuildings());
      this.survival.restore(null, seed);
      this.stations.restore(null);
      this.weather.restore(null, seed, this.generation.version);
      this.wildlife.restore(null, seed);
      Object.assign(this.combatSettings, defaultCombatSettings);
      this.selectedSlot = 0;
      this.dirty = false;
      this.lastError = "";
      this.revision++;
    } finally {
      if (generation === this.loadEpoch) {
        this.ready = true;
        this.changed();
        await this.flush();
      }
    }
  }
  dispose(): void {
    if (this.disposed) return;
    this.survival.onChange();
    modSession.unbind(this);
    this.disposed = true;
    this.inventoryListeners.clear();
    this.loadEpoch++;
    void this.flush()
      .catch(() => {})
      .finally(() => this.repository.close());
  }
}
