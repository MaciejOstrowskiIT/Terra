import {
  CraftingService,
  type CraftingState,
  emptyCrafting,
} from "./CraftingService";
import { recipeRegistry, type CraftingRecipe } from "./RecipeRegistry";
import {
  stationRegistry,
  fuelRegistry,
  technologyRegistry,
  repairRegistry,
  type StationDefinition,
} from "./StationRegistry";
import { upgradeRule, itemMaximum, itemLevel } from "./EquipmentStats";
import {
  InventoryService,
  addToDraft,
  copyInventory,
  type InventoryState,
  type OperationResult,
} from "../inventory/InventoryService";
import { itemRegistry } from "../items/ItemRegistry";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import { profiler } from "../profiling/PerformanceProfiler";
import { craftXP } from "../progression/ProgressionGameplay";
export interface StationState {
  level: number;
  workMs: number;
  burnLeft: number;
  burnRate?: number;
  temperature: number;
  jobs: CraftingState;
}
export interface TechnologyState {
  version: 1;
  stations: Record<string, StationState>;
  unlocked: string[];
  discovered: string[];
  recipes: string[];
}
export const emptyTechnology = (): TechnologyState => ({
  version: 1,
  stations: {},
  unlocked: ["terra:primitive"],
  discovered: [],
  recipes: [],
});
interface Runtime {
  state: StationState;
  inventory: InventoryService;
  engine: CraftingService;
  status: string;
}
export const stationSlots = (d: StationDefinition) => ({
  inputs: Array.from({ length: d.inputSlots }, (_, i) => i),
  fuel: d.inputSlots,
  outputs: Array.from(
    { length: d.outputSlots },
    (_, i) => d.inputSlots + 1 + i,
  ),
});
const fail = (error: string): OperationResult => ({ ok: false, error });
export function consumeMaterials(
  draft: InventoryState,
  costs: readonly { itemId: string; quantity: number }[],
  locked: (slot: number) => boolean = () => false,
  slots = Array.from({ length: 36 }, (_, i) => i),
): boolean {
  for (const cost of costs) {
    let need = cost.quantity;
    for (const i of slots) {
      const a = draft.slots[i];
      if (!a || a.itemId !== cost.itemId || locked(i)) continue;
      const n = Math.min(need, a.quantity);
      a.quantity -= n;
      need -= n;
      if (!a.quantity) draft.slots[i] = null;
      if (!need) break;
    }
    if (need) return false;
  }
  return true;
}
/** Station queues use the same reservation/completion engine as hand crafting.
 * Only their simulation clock advances while fuel and world time are available. */
export class StationService {
  state = emptyTechnology();
  revision = 0;
  private runtimes = new Map<string, Runtime>();
  private elapsed = 0;
  private lastClock = 0;
  readonly metrics = {
    stations: 0,
    jobs: 0,
    cpuMs: 0,
    meshes: 0,
    colliders: 0,
    particles: 0,
    lights: 0,
  };
  constructor(
    private store: Pick<
      WorldMutationStore,
      | "buildings"
      | "inventory"
      | "survival"
      | "crafting"
      | "ready"
      | "lastError"
    > &
      Partial<Pick<WorldMutationStore, "characterId" | "resolveProgression">>,
  ) {
    store.buildings.containerLocked = (id, slot) =>
      this.runtime(id)?.engine.isLocked(slot) ?? false;
    store.buildings.containerAccepts = (id, slot, item) => {
      const d = this.definition(id);
      if (!d) return true;
      const slots = stationSlots(d);
      return (
        slots.inputs.includes(slot) ||
        (slot === slots.fuel &&
          d.fuels.some((f) => fuelRegistry.get(f)?.itemId === item))
      );
    };
    store.crafting.requirement = (r) => this.recipeLock(r);
  }
  definition(id: string): StationDefinition | undefined {
    return stationRegistry.get(this.store.buildings.get(id)?.type ?? "");
  }
  private runtime(id: string): Runtime | undefined {
    const p = this.store.buildings.get(id),
      d = this.definition(id);
    if (!p?.container || !d) return;
    let r = this.runtimes.get(id);
    if (r) return r;
    const state = this.state.stations[id] ?? {
        level: 1,
        workMs: 0,
        burnLeft: 0,
        temperature: 20,
        jobs: emptyCrafting(),
      },
      inventory = new InventoryService(),
      engine = new CraftingService(inventory, () => state.workMs),
      slots = stationSlots(d);
    inventory.restore(p.container);
    engine.station = d.id;
    engine.inputSlots = slots.inputs;
    engine.outputSlots = slots.outputs;
    engine.canCraft = () =>
      this.store.ready && !this.store.lastError && !this.store.survival.dead;
    engine.requirement = (recipe) => this.recipeLock(recipe, id);
    engine.owner = () => this.store.characterId;
    engine.speed = () => this.store.survival.stats.craftingMultiplier;
    engine.onCommitted = (job, recipe) => {
      const progression = job.owner
        ? this.store.resolveProgression?.(job.owner)
        : undefined;
      if (progression)
        craftXP(
          progression,
          job,
          recipe,
          `station:${id}`,
          this.store.survival.state.realElapsed,
        );
    };
    engine.restore(state.jobs);
    r = { state, inventory, engine, status: "Idle" };
    this.state.stations[id] = state;
    this.runtimes.set(id, r);
    engine.onChange = () => this.changed(id);
    engine.onComplete = (_name) => {
      this.discoverInventory(inventory.snapshot());
      this.refreshTechnology();
    };
    return r;
  }
  private sync(id: string): Runtime | undefined {
    const r = this.runtime(id),
      p = this.store.buildings.get(id);
    if (!r || !p?.container) return;
    const box = copyInventory(p.container);
    box.nextId = this.store.inventory.snapshot().nextId;
    r.inventory.restore(box);
    return r;
  }
  private changed(id?: string): void {
    if (id) {
      const r = this.runtimes.get(id),
        p = this.store.buildings.get(id);
      if (r && p?.container) {
        p.container = r.inventory.snapshot();
        r.state.jobs = r.engine.snapshot();
        const player = this.store.inventory.snapshot();
        if (p.container.nextId > player.nextId) {
          player.nextId = p.container.nextId;
          this.store.inventory.restore(player);
        }
      }
    }
    this.revision++;
    this.store.survival.onChange();
  }
  recipeLock(recipe: CraftingRecipe, id?: string): string | undefined {
    this.refreshTechnology();
    if (recipe.technology && !this.state.unlocked.includes(recipe.technology))
      return `Locked: ${technologyRegistry.get(recipe.technology)?.name ?? recipe.technology}. ${this.technologyReason(recipe.technology)}`;
    if (recipe.prerequisites?.some((p) => !this.state.recipes.includes(p)))
      return "Discover the prerequisite recipes first.";
    if (id) {
      const d = this.definition(id),
        r = this.runtime(id);
      if (
        !d ||
        !r ||
        recipe.station !== d.id ||
        (!d.recipes.includes("*") && !d.recipes.includes(recipe.id))
      )
        return "This station does not accept that recipe.";
      if (d.tier + r.state.level - 1 < (recipe.stationTier ?? 0))
        return `Requires station tier ${recipe.stationTier}; upgrade this station.`;
    }
    return;
  }
  technologyReason(id: string): string {
    const t = technologyRegistry.get(id);
    if (!t) return "Missing technology definition.";
    return [
      t.prerequisites
        .filter((p) => !this.state.unlocked.includes(p))
        .map((p) => technologyRegistry.get(p)?.name ?? p)
        .join(", "),
      t.discover
        .filter((i) => !this.state.discovered.includes(i))
        .map((i) => "Discover " + (itemRegistry.get(i)?.name ?? i))
        .join(", "),
      t.station
        ? `${stationRegistry.get(t.station)?.name ?? t.station} level ${t.stationLevel ?? 1}`
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  private discoverInventory(inv: InventoryState): void {
    for (const a of inv.slots)
      if (a && !this.state.discovered.includes(a.itemId))
        this.state.discovered.push(a.itemId);
  }
  refreshTechnology(): void {
    this.discoverInventory(this.store.inventory.snapshot());
    const pieces = [...this.store.buildings.pieces.values()];
    let changed = true;
    for (const p of pieces)
      if (stationRegistry.get(p.type) && p.container)
        this.discoverInventory(p.container);
    while (changed) {
      changed = false;
      for (const t of technologyRegistry.all())
        if (
          !this.state.unlocked.includes(t.id) &&
          t.prerequisites.every((p) => this.state.unlocked.includes(p)) &&
          t.discover.every((i) => this.state.discovered.includes(i)) &&
          (!t.station ||
            pieces.some(
              (p) =>
                p.type === t.station &&
                (this.state.stations[p.id]?.level ?? 1) >=
                  (t.stationLevel ?? 1),
            ))
        ) {
          this.state.unlocked.push(t.id);
          changed = true;
        }
    }
    for (const recipe of recipeRegistry.all())
      if (
        !this.state.recipes.includes(recipe.id) &&
        (!recipe.technology ||
          this.state.unlocked.includes(recipe.technology)) &&
        recipe.ingredients.every((i) =>
          this.state.discovered.includes(i.itemId),
        )
      )
        this.state.recipes.push(recipe.id);
  }
  /** Read-only UI planning through the same reservation rules used when queueing. */
  preview(id: string, recipeId: string, quantity = 1): OperationResult {
    return (
      this.sync(id)?.engine.preview(recipeId, quantity) ??
      fail("Station unavailable.")
    );
  }
  available(id: string, itemId: string): number {
    return this.sync(id)?.engine.available(itemId) ?? 0;
  }
  enqueue(id: string, recipeId: string, quantity = 1): OperationResult {
    const r = this.sync(id),
      recipe = recipeRegistry.get(recipeId);
    if (!r || !recipe) return fail("Station or recipe unavailable.");
    const result = r.engine.enqueue(recipeId, quantity);
    r.status = result.ok ? "Queued" : (result.error ?? "Blocked");
    return result;
  }
  cancel(id: string, job: number): OperationResult {
    const r = this.sync(id);
    return r ? r.engine.cancel(job) : fail("Station unavailable.");
  }
  /** Transfer only missing ingredients into station input slots in one world save. */
  supply(id: string, recipeId: string, quantity = 1): OperationResult {
    if (!this.store.buildings.canEdit())
      return fail("Saving or gameplay is unavailable.");
    const r = this.sync(id),
      p = this.store.buildings.get(id),
      d = this.definition(id),
      recipe = recipeRegistry.get(recipeId);
    if (
      !r ||
      !p?.container ||
      !d ||
      !recipe ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 10 ||
      recipe.station !== d.id
    )
      return fail("Invalid supply request.");
    const player = this.store.inventory.snapshot(),
      box = copyInventory(p.container),
      slots = stationSlots(d).inputs;
    box.nextId = player.nextId;
    for (const c of recipe.ingredients) {
      const need = Math.max(
        0,
        c.quantity * quantity - r.engine.available(c.itemId),
      );
      if (
        need &&
        (!consumeMaterials(
          player,
          [{ itemId: c.itemId, quantity: need }],
          this.store.inventory.isLocked,
        ) ||
          addToDraft(box, c.itemId, need, slots, (s) => r.engine.isLocked(s)))
      )
        return fail("Missing supplies or input space. Nothing moved.");
    }
    player.nextId = box.nextId;
    this.store.inventory.restore(player);
    p.container = box;
    this.sync(id);
    this.changed();
    return { ok: true };
  }
  view(id: string):
    | {
        definition: StationDefinition;
        state: StationState;
        status: string;
        jobs: ReturnType<CraftingService["snapshot"]>["jobs"];
        progress: number;
      }
    | undefined {
    const r = this.runtime(id),
      d = this.definition(id);
    if (!r || !d) return;
    const j = r.engine.jobs[0];
    return {
      definition: d,
      state: r.state,
      status: r.status,
      jobs: [...r.engine.jobs],
      progress: j
        ? Math.max(
            0,
            Math.min(
              1,
              (r.state.workMs - j.startedAt) / (j.finishAt - j.startedAt),
            ),
          )
        : 0,
    };
  }
  update(): void {
    const now = this.store.survival.clockMs,
      dt = Math.max(0, (now - this.lastClock) / 1000);
    this.lastClock = now;
    this.elapsed += dt;
    if (
      this.elapsed < 0.25 ||
      !this.store.ready ||
      this.store.lastError ||
      this.store.survival.dead
    )
      return;
    const seconds = this.elapsed;
    this.elapsed = 0;
    const start = performance.now();
    this.refreshTechnology();
    let count = 0,
      jobs = 0;
    for (const p of this.store.buildings.pieces.values())
      if (stationRegistry.get(p.type)) {
        count++;
        const r = this.runtime(p.id),
          d = this.definition(p.id)!;
        if (!r) continue;
        jobs += r.engine.jobs.length;
        if (!r.engine.jobs.length) {
          r.status = "Idle";
          r.state.temperature = Math.max(
            20,
            r.state.temperature - seconds * 12,
          );
          continue;
        }
        this.sync(p.id);
        let left = seconds,
          guard = 0;
        while (left > 1e-7 && r.engine.jobs.length && guard++ < 128) {
          const speed = d.speed * (1 + (r.state.level - 1) * 0.15),
            first = r.engine.jobs[0],
            needed = Math.max(
              0,
              (first.finishAt - r.state.workMs) / 1000 / speed,
            );
          let step = Math.min(left, needed);
          if (d.fuels.length) {
            if (r.state.burnLeft <= 1e-8) {
              const slot = stationSlots(d).fuel,
                a = r.inventory.get(slot),
                f = fuelRegistry
                  .all()
                  .find(
                    (f) =>
                      f.itemId === a?.itemId &&
                      d.fuels.includes(f.id) &&
                      f.stations.includes(d.id),
                  );
              if (!a || !f) {
                r.status = "Paused · add fuel";
                break;
              }
              r.inventory.atomic((inv) => {
                const item = inv.slots[slot];
                if (!item) return false;
                if (--item.quantity === 0) inv.slots[slot] = null;
                return true;
              }, false);
              r.state.burnLeft = f.energy;
              r.state.burnRate = f.energy / f.duration;
              r.state.temperature = f.temperature ?? 650;
            }
            const rate = d.fuelRate * (r.state.burnRate ?? 1);
            step = Math.min(step, r.state.burnLeft / rate);
            r.state.burnLeft = Math.max(0, r.state.burnLeft - step * rate);
          }
          r.state.workMs += step * speed * 1000;
          left -= step;
          r.status = "Processing";
          r.engine.update();
          if (step === 0 && r.engine.jobs[0]?.id === first.id) {
            r.status = "Paused · output blocked";
            break;
          }
        }
        this.changed(p.id);
      }
    for (const id of this.runtimes.keys())
      if (!this.store.buildings.get(id)) {
        this.runtimes.delete(id);
        delete this.state.stations[id];
      }
    this.metrics.stations = count;
    this.metrics.jobs = jobs;
    this.metrics.cpuMs = performance.now() - start;
    for (const [key, value] of Object.entries(this.metrics))
      profiler.setCounter(`stations.${key}`, value);
  }
  upgradeStation(id: string): OperationResult {
    const r = this.sync(id),
      d = this.definition(id);
    if (!r || !d || !this.store.buildings.canEdit())
      return fail("Station unavailable.");
    if (r.state.level >= d.maxLevel)
      return fail("Maximum station level reached.");
    const costs = d.upgradeCosts.map((c) => ({
      ...c,
      quantity: c.quantity * r.state.level,
    }));
    const result = this.store.inventory.atomic(
      (inv) => consumeMaterials(inv, costs, this.store.inventory.isLocked),
      false,
    );
    if (!result.ok) return fail("Not enough materials to upgrade the station.");
    r.state.level++;
    this.refreshTechnology();
    this.changed();
    return { ok: true };
  }
  equipmentPreview(
    id: string,
    slot: number,
    repair = false,
  ): {
    ok: boolean;
    error?: string;
    costs?: { itemId: string; quantity: number }[];
    maximum?: number;
    level?: number;
    restore?: number;
  } {
    const d = this.definition(id),
      r = this.runtime(id),
      a = this.store.inventory.get(slot);
    if (
      !d ||
      !r ||
      !a?.durability ||
      this.store.inventory.isLocked(slot) ||
      slot === 36
    )
      return fail("Select unreserved equipment from your pack.");
    const maximum = itemMaximum(a),
      level = itemLevel(a);
    if (repair) {
      const rule = repairRegistry
        .all()
        .find((r) => r.items.includes(a.itemId) && r.stations.includes(d.id));
      if (!rule) return fail("This station cannot repair that item.");
      if (a.durability >= maximum) return fail("Already fully repaired.");
      const missing = 1 - a.durability / maximum,
        costs = rule.costs.map((c) => ({
          ...c,
          quantity: Math.max(1, Math.ceil(c.quantity * missing)),
        }));
      let fraction = 1;
      if (rule.partial)
        for (const c of costs)
          fraction = Math.min(
            fraction,
            this.store.crafting.available(c.itemId) / c.quantity,
          );
      if (fraction <= 0) return fail("Missing repair materials.");
      return {
        ok: true,
        costs: costs.map((c) => ({
          ...c,
          quantity: Math.max(1, Math.ceil(c.quantity * fraction)),
        })),
        maximum,
        level,
        restore: Math.max(1, Math.floor((maximum - a.durability) * fraction)),
      };
    }
    const rule = upgradeRule(a.itemId);
    if (
      !rule ||
      rule.station !== d.id ||
      d.tier + r.state.level - 1 < rule.stationTier
    )
      return fail("Use the required upgraded workbench or forge.");
    if (level >= rule.maxLevel) return fail("Maximum equipment level reached.");
    return {
      ok: true,
      costs: rule.costs.map((c) => ({
        ...c,
        quantity: c.quantity * level * level,
      })),
      level: level + 1,
      maximum: itemMaximum({
        ...a,
        metadata: { ...a.metadata, upgradeLevel: level + 1 },
      }),
    };
  }
  improve(
    id: string,
    slot: number,
    uid: string,
    repair = false,
  ): OperationResult {
    if (!this.store.buildings.canEdit())
      return fail("Saving or gameplay is unavailable.");
    const plan = this.equipmentPreview(id, slot, repair);
    if (!plan.ok) return plan;
    const result = this.store.inventory.atomic((inv) => {
      const a = inv.slots[slot];
      if (!a || a.uid !== uid || !a.durability) return false;
      const old = itemMaximum(a),
        ratio = a.durability / old;
      if (
        !consumeMaterials(
          inv,
          plan.costs!,
          (i) => i === slot || this.store.inventory.isLocked(i),
        )
      )
        return false;
      if (repair)
        a.durability = Math.min(old, a.durability + (plan.restore ?? 0));
      else {
        a.metadata = { ...a.metadata, upgradeLevel: plan.level! };
        a.durability = Math.max(1, Math.round(plan.maximum! * ratio));
      }
      return true;
    }, false);
    if (result.ok) this.changed();
    return result;
  }
  snapshot(): TechnologyState {
    for (const [id, r] of this.runtimes) {
      r.state.jobs = r.engine.snapshot();
      this.state.stations[id] = r.state;
    }
    return structuredClone(this.state);
  }
  restore(raw: unknown): void {
    this.state = emptyTechnology();
    this.runtimes.clear();
    this.elapsed = 0;
    this.lastClock = this.store.survival.clockMs;
    if (raw) {
      const v = raw as TechnologyState;
      if (v.version !== 1) throw new Error("Unsupported station save version.");
      for (const k of ["unlocked", "discovered", "recipes"] as const)
        if (Array.isArray(v[k]))
          this.state[k] = [
            ...new Set(v[k].filter((i) => typeof i === "string")),
          ];
      for (const [id, s] of Object.entries(v.stations ?? {})) {
        if (
          !this.definition(id) ||
          !s ||
          !Number.isFinite(s.workMs) ||
          s.workMs < 0 ||
          !Number.isFinite(s.burnLeft) ||
          s.burnLeft < 0 ||
          s.burnLeft > 1e5 ||
          !Number.isInteger(s.level) ||
          s.level < 1 ||
          s.level > 4
        )
          continue;
        this.state.stations[id] = {
          level: s.level,
          workMs: s.workMs,
          burnLeft: s.burnLeft,
          burnRate:
            typeof s.burnRate === "number" &&
            Number.isFinite(s.burnRate) &&
            s.burnRate > 0
              ? s.burnRate
              : 1,
          temperature: Number.isFinite(s.temperature)
            ? Math.max(20, Math.min(2000, s.temperature))
            : 20,
          jobs: s.jobs ?? emptyCrafting(),
        };
      }
    }
    this.revision++;
    this.refreshTechnology();
  }
}
