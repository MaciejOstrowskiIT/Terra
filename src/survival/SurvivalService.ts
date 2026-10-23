import { COOKING_RECIPES } from "./CookingRecipes";
import { modHooks } from "../mods/ModHooks";
import { CONSUMABLES, applyConsumableEffect } from "./ConsumableEffects";
import { PlayerStats } from "../player/PlayerStats";
import { StatusEffects, type Effect } from "./StatusEffects";
import {
  addToDraft,
  emptyInventory,
  makeItem,
  type InventoryService,
} from "../inventory/InventoryService";
import type { BuildingService } from "../building/BuildingService";
import type { Vec3 } from "../building/BuildingRegistry";
import type { CraftingService } from "../crafting/CraftingService";
import { emptyCrafting } from "../crafting/CraftingService";

export type FoodKind = "berries" | "mushrooms" | "edible-plant";
export const FOOD: Record<
  FoodKind,
  { item: string; quantity: number; regrow: number }
> = {
  berries: { item: "berries", quantity: 3, regrow: 86400 },
  mushrooms: { item: "mushrooms", quantity: 2, regrow: 129600 },
  "edible-plant": { item: "edible-greens", quantity: 2, regrow: 86400 },
};
export interface FireState {
  fuel: number;
  job: null | {
    remaining: number;
    total: number;
    output: string;
    owner?: string;
    source?: string;
  };
}
export interface SurvivalState {
  oxygen?: number;
  elapsed: number;
  realElapsed: number;
  health: number;
  stamina: number;
  hunger: number;
  thirst: number;
  bodyTemperature: number;
  wetness: number;
  effects: Effect[];
  foods: Record<string, number>;
  extraFoods: { id: string; kind: FoodKind; position: Vec3 }[];
  fires: Record<string, FireState>;
  dead: boolean;
  deathPosition: Vec3 | null;
  deathReason: string;
  corpseId: string | null;
  respawnId: string | null;
  life: number;
}
export interface Environment {
  headSubmerged?: boolean;
  roofed?: boolean;
  weatherWetting?: number;
  windChill?: number;
  temperatureResponse?: number;
  temperature: number;
  sheltered: boolean;
  heat: number;
  inWater: boolean;
  moving: boolean;
  sprinting: boolean;
  position: Vec3;
}
export const survivalConfig = {
  dayDuration: 2400,
  hungerDuration: 1800,
  thirstDuration: 1200,
  healthRegen: 0.35,
  temperatureResponse: 0.025,
  coolingResponse: 0.0025,
  woodFuel: 1800,
  cookDuration: 360,
  respawnHunger: 75,
  respawnThirst: 75,
  respawnHealth: 100,
  respawnStamina: 100,
  respawnTemperature: 37,
};
const bounded = (
  v: unknown,
  fallback: number,
  min: number,
  max: number,
): number =>
  typeof v === "number" && Number.isFinite(v)
    ? Math.max(min, Math.min(max, v))
    : fallback;
export class SurvivalService {
  generationVersion: 1 | 2 = 1;
  readonly stats = new PlayerStats();
  readonly effects = new StatusEffects();
  readonly config = { ...survivalConfig };
  state!: SurvivalState;
  seed = "";
  needsEnabled = true;
  timeSpeed = 1;
  ambient = 20;
  sheltered = false;
  heat = 0;
  useRemaining = 0;
  private useSlot = -1;
  private useUid = "";
  private saveElapsed = 0;
  private damageRecovery = 0;
  canAct: () => boolean = () => true;
  onChange: (critical?: boolean) => void = () => {};
  onDeath: () => void = () => {};
  onMessage: (message: string) => void = () => {};
  characterId = "single-player";
  onCooked: (source: string, amount: number, owner?: string) => void = () => {};
  onForaged: (source: string) => void = () => {};
  constructor(
    readonly inventory: InventoryService,
    readonly buildings: BuildingService,
    readonly crafting: CraftingService,
  ) {
    this.restore(null, "");
  }
  get hour(): number {
    return (9 + this.state.elapsed / 3600) % 24;
  }
  get clockMs(): number {
    return this.state.realElapsed * 1000;
  }
  get dead(): boolean {
    return this.state.dead;
  }
  snapshot(): SurvivalState {
    return structuredClone({
      ...this.state,
      health: this.stats.health,
      stamina: this.stats.stamina,
      hunger: this.stats.hunger,
      thirst: this.stats.thirst,
      bodyTemperature: this.stats.bodyTemperature,
      wetness: this.stats.wetness,
      oxygen: this.stats.oxygen,
      effects: this.effects.active,
    });
  }
  restore(raw: unknown, seed: string): void {
    this.seed = seed;
    const v = (
      raw && typeof raw === "object" ? raw : {}
    ) as Partial<SurvivalState>;
    this.stats.reset();
    for (const k of [
      "health",
      "stamina",
      "hunger",
      "thirst",
      "wetness",
    ] as const)
      this.stats[k] = bounded(
        v[k],
        k === "wetness" ? 0 : 100,
        0,
        k === "health"
          ? this.stats.config.maxHealth
          : k === "stamina"
            ? this.stats.config.maxStamina
            : 100,
      );
    this.stats.oxygen = bounded(v.oxygen, 100, 0, this.stats.maxOxygen);
    this.stats.bodyTemperature = bounded(v.bodyTemperature, 37, 25, 45);
    this.effects.restore(v.effects);
    const position =
      Array.isArray(v.deathPosition) &&
      v.deathPosition.length === 3 &&
      v.deathPosition.every((n) => Number.isFinite(n) && Math.abs(n) < 1e8)
        ? (v.deathPosition as Vec3)
        : null;
    this.state = {
      elapsed: bounded(v.elapsed, 0, 0, 1e12),
      realElapsed: bounded(v.realElapsed, 0, 0, 1e12),
      health: this.stats.health,
      stamina: this.stats.stamina,
      hunger: this.stats.hunger,
      thirst: this.stats.thirst,
      bodyTemperature: this.stats.bodyTemperature,
      wetness: this.stats.wetness,
      oxygen: this.stats.oxygen,
      effects: [],
      foods: {},
      extraFoods: [],
      fires: {},
      dead: v.dead === true || this.stats.health === 0,
      deathPosition: position,
      deathReason:
        typeof v.deathReason === "string"
          ? v.deathReason.slice(0, 80)
          : "The wilderness claimed you.",
      corpseId: typeof v.corpseId === "string" ? v.corpseId : null,
      respawnId: typeof v.respawnId === "string" ? v.respawnId : null,
      life: bounded(v.life, 1, 1, 1e9),
    };
    if (v.foods && typeof v.foods === "object")
      for (const [id, t] of Object.entries(v.foods))
        if (
          id.startsWith(
            `f${this.generationVersion}:${encodeURIComponent(seed)}:`,
          ) &&
          Number.isFinite(t) &&
          t > this.state.elapsed
        )
          this.state.foods[id] = Math.min(t, this.state.elapsed + 259200);
    if (Array.isArray(v.extraFoods))
      for (const n of v.extraFoods.slice(0, 100))
        if (
          n &&
          n.id?.startsWith(
            `f${this.generationVersion}:${encodeURIComponent(seed)}:extra:`,
          ) &&
          Object.hasOwn(FOOD, n.kind) &&
          Array.isArray(n.position) &&
          n.position.length === 3 &&
          n.position.every((p) => Number.isFinite(p) && Math.abs(p) < 1e8)
        )
          this.state.extraFoods.push(structuredClone(n));
    for (const piece of this.buildings.pieces.values())
      if (piece.type === "campfire") {
        const f = v.fires?.[piece.id];
        const input = piece.container?.slots[0];
        const job =
          f?.job &&
          input &&
          input.quantity === 1 &&
          !piece.container?.slots[1] &&
          COOKING_RECIPES[input.itemId]?.output === f.job.output
            ? {
                remaining: bounded(f.job.remaining, 360, 0, 3600),
                total: bounded(f.job.total, 360, 1, 3600),
                output: f.job.output,
                owner:
                  typeof f.job.owner === "string" && f.job.owner.length <= 128
                    ? f.job.owner
                    : undefined,
                source:
                  typeof f.job.source === "string" && f.job.source.length <= 480
                    ? f.job.source
                    : undefined,
              }
            : null;
        this.state.fires[piece.id] = {
          fuel: bounded(f?.fuel, piece.lit ? 1800 : 0, 0, 86400),
          job,
        };
        if (!this.state.fires[piece.id].fuel) piece.lit = false;
      }
    this.useRemaining = 0;
    this.saveElapsed = 0;
    this.damageRecovery = 0;
    this.needsEnabled = true;
    this.timeSpeed = 1;
  }
  step(dt: number, e: Environment): void {
    if (this.dead) return;
    e = modHooks.environment(e);
    this.state.realElapsed += dt;
    const gameDt = ((dt * 86400) / this.config.dayDuration) * this.timeSpeed;
    this.state.elapsed += gameDt;
    this.ambient = e.temperature;
    this.sheltered = e.sheltered;
    this.heat = e.heat;
    this.damageRecovery = Math.max(0, this.damageRecovery - dt);
    this.effects.step(dt);
    this.condition("sheltered", e.sheltered);
    this.condition(
      "rested",
      e.sheltered &&
        e.heat > 1 &&
        !e.moving &&
        this.stats.hunger > 30 &&
        this.stats.thirst > 30,
    );
    const s = this.stats;
    s.oxygen = Math.max(
      0,
      Math.min(s.maxOxygen, s.oxygen + (e.headSubmerged ? -6 : 22) * dt),
    );
    if (e.headSubmerged && s.oxygen === 0) {
      s.health = Math.max(0, s.health - 5 * dt);
      this.damageRecovery = 6;
      if (s.health === 0) {
        this.die(e.position, "Drowning");
        return;
      }
    }
    if (this.needsEnabled) {
      s.hunger = Math.max(
        0,
        s.hunger -
          (100 / this.config.hungerDuration) *
            dt *
            (e.moving ? 1.3 : 1) *
            (e.sprinting ? 1.3 : 1),
      );
      s.thirst = Math.max(
        0,
        s.thirst -
          (100 / this.config.thirstDuration) *
            dt *
            (e.sprinting ? 1.8 : 1) *
            (this.effects.has("food-poisoning") ? 2 : 1),
      );
      s.wetness = Math.max(
        0,
        Math.min(
          100,
          s.wetness +
            (e.inWater
              ? 30
              : (e.weatherWetting ?? 0) -
                (0.8 + e.heat * 0.25 + (e.sheltered ? 0.5 : 0))) *
              dt,
        ),
      );
      const felt =
        e.temperature +
        e.heat -
        (e.windChill ?? 0) -
        s.wetness * 0.1 +
        (e.sheltered ? 5 : 0);
      const target = 37 + Math.min(4, Math.max(-8, (felt - 18) * 0.16));
      // Cold exposure builds over minutes; reaching warmth still allows prompt recovery.
      const response =
        target < 37 && target < s.bodyTemperature
          ? Math.min(
              this.config.coolingResponse,
              this.config.temperatureResponse,
            )
          : this.config.temperatureResponse;
      s.bodyTemperature +=
        (target - s.bodyTemperature) *
        (1 - Math.exp(-dt * response * (e.temperatureResponse ?? 1)));
      this.condition("starving", s.hunger <= 0);
      this.condition("dehydrated", s.thirst <= 0);
      this.condition("wet", s.wetness > 25);
      this.condition("cold", s.bodyTemperature < 36 && s.bodyTemperature >= 35);
      this.condition("freezing", s.bodyTemperature < 35);
      this.condition("overheated", s.bodyTemperature > 38.5);
      s.health = Math.max(
        0,
        Math.min(
          s.config.maxHealth,
          s.health +
            (this.effects.damage
              ? -this.effects.damage
              : this.damageRecovery === 0 &&
                  s.hunger > 55 &&
                  s.thirst > 55 &&
                  s.bodyTemperature > 36 &&
                  s.bodyTemperature < 38
                ? this.config.healthRegen * (this.effects.has("rested") ? 2 : 1)
                : 0) *
              dt,
        ),
      );
    }
    s.hunger = Math.max(
      0,
      s.hunger - (this.needsEnabled ? s.pendingJumpHunger : 0),
    );
    s.pendingJumpHunger = 0;
    s.staminaRecovery = this.effects.stamina;
    if (s.health <= 0) {
      this.die(
        e.position,
        this.effects.has("dehydrated")
          ? "Dehydration"
          : this.effects.has("freezing")
            ? "Exposure"
            : this.effects.has("starving")
              ? "Starvation"
              : "The wilderness",
      );
      return;
    }
    for (const [id, f] of Object.entries(this.state.fires)) {
      const p = this.buildings.get(id);
      if (!p) {
        delete this.state.fires[id];
        continue;
      }
      if (!p.lit) continue;
      const burnt = Math.min(f.fuel, gameDt);
      f.fuel -= burnt;
      if (f.job && p.container?.slots[0]) {
        f.job.remaining = Math.max(0, f.job.remaining - burnt);
        if (f.job.remaining === 0) {
          const a = p.container.slots[0];
          a.itemId = f.job.output;
          if (a.itemId === "clean-water")
            a.metadata = {
              charges: Math.floor(bounded(a.metadata?.charges, 3, 1, 3)),
            };
          p.container.slots[1] = a;
          p.container.slots[0] = null;
          if (f.job.source)
            this.onCooked(f.job.source, a.quantity, f.job.owner);
          f.job = null;
          this.onChange(true);
        }
      }
      if (f.fuel <= 0) {
        p.lit = false;
        this.buildings.touch(false);
      }
    }
    if (this.useRemaining > 0) {
      this.useRemaining = Math.max(0, this.useRemaining - dt);
      if (!this.useRemaining) this.finishUse();
    }
    this.saveElapsed += dt;
    if (this.saveElapsed >= 5) {
      this.saveElapsed = 0;
      for (const [id, t] of Object.entries(this.state.foods))
        if (t <= this.state.elapsed) delete this.state.foods[id];
      this.onChange();
    }
  }
  private condition(
    id: Parameters<StatusEffects["refresh"]>[0],
    yes: boolean,
  ): void {
    if (yes) this.effects.refresh(id);
    else this.effects.remove(id);
  }
  use(slot: number): boolean {
    const a = this.inventory.get(slot);
    if (
      !this.canAct() ||
      this.dead ||
      this.useRemaining ||
      !a ||
      !CONSUMABLES[a.itemId] ||
      this.inventory.isLocked(slot)
    )
      return false;
    this.useSlot = slot;
    this.useUid = a.uid;
    this.useRemaining = 0.85;
    return true;
  }
  cancelUse(): void {
    this.useRemaining = 0;
  }
  private finishUse(): void {
    const a = this.inventory.get(this.useSlot),
      d = a && CONSUMABLES[a.itemId];
    if (
      !this.canAct() ||
      !a ||
      a.uid !== this.useUid ||
      !d ||
      this.dead ||
      this.inventory.isLocked(this.useSlot)
    ) {
      this.onMessage("Item moved or reserved. Use canceled.");
      return;
    }
    const result = this.inventory.atomic((draft) => {
      const item = draft.slots[this.useSlot]!;
      if (d.charges) {
        const n =
          Math.floor(bounded(item.metadata?.charges, d.charges, 1, d.charges)) -
          1;
        if (n <= 0) {
          item.itemId = "water-container";
          delete item.metadata;
        } else item.metadata = { charges: n };
      } else if (--item.quantity === 0) draft.slots[this.useSlot] = null;
      return true;
    }, false);
    if (!result.ok) return;
    applyConsumableEffect(this.stats, this.effects, d);
    this.onChange(true);
    this.onMessage("Supplies consumed.");
  }
  collectFood(id: string, kind: FoodKind): boolean {
    if (
      !this.canAct() ||
      this.dead ||
      this.foodRemoved(id) ||
      !id.startsWith(
        `f${this.generationVersion}:${encodeURIComponent(this.seed)}:`,
      )
    )
      return false;
    const food = FOOD[kind];
    if (
      !this.inventory.atomic(
        (d) =>
          addToDraft(
            d,
            food.item,
            food.quantity,
            undefined,
            this.inventory.isLocked,
          ) === 0,
        false,
      ).ok
    ) {
      this.onMessage("Pack full. Make room before gathering food.");
      return false;
    }
    this.state.foods[id] = this.state.elapsed + food.regrow;
    this.onForaged(`${id}:${this.state.foods[id]}`);
    this.onChange(true);
    this.onMessage(`Gathered ${food.quantity} × ${food.item}.`);
    return true;
  }
  foodRemoved(id: string): boolean {
    return (this.state.foods[id] ?? 0) > this.state.elapsed;
  }
  fire(id: string): FireState {
    return (this.state.fires[id] ??= { fuel: 0, job: null });
  }
  addFuel(id: string): boolean {
    const p = this.buildings.get(id);
    if (
      !this.canAct() ||
      this.dead ||
      p?.type !== "campfire" ||
      this.fire(id).fuel > 84600
    )
      return false;
    const ok = this.takeOne("wood");
    if (!ok) return false;
    this.fire(id).fuel += this.config.woodFuel;
    this.onChange(true);
    return true;
  }
  toggleFire(id: string): boolean {
    const p = this.buildings.get(id);
    if (
      !this.canAct() ||
      this.dead ||
      p?.type !== "campfire" ||
      (!p.lit && this.fire(id).fuel <= 0)
    )
      return false;
    p.lit = !p.lit;
    this.buildings.touch(false);
    return true;
  }
  cook(id: string, itemId: string): boolean {
    const recipe = COOKING_RECIPES[itemId];
    if (!recipe) return false;
    const p = this.buildings.get(id),
      f = this.fire(id);
    if (
      !this.canAct() ||
      this.dead ||
      !p?.container ||
      p.type !== "campfire" ||
      f.job ||
      p.container.slots.some(Boolean)
    )
      return false;
    const slot = this.inventory.slots.findIndex(
      (a, i) => i < 36 && a?.itemId === itemId && !this.inventory.isLocked(i),
    );
    if (slot < 0) return false;
    let input: ReturnType<typeof makeItem> | null = null;
    if (
      !this.inventory.atomic((d) => {
        const a = d.slots[slot]!;
        input =
          a.quantity === 1 ? structuredClone(a) : makeItem(d, a.itemId, 1);
        if (--a.quantity === 0) d.slots[slot] = null;
        return true;
      }, false).ok
    )
      return false;
    p.container.slots[0] = input;
    f.job = {
      remaining: recipe.duration * (this.config.cookDuration / 360),
      total: recipe.duration * (this.config.cookDuration / 360),
      output: recipe.output,
      owner: this.characterId,
      source: `${id}:${this.state.realElapsed}:${input!.uid}`,
    };
    this.onChange(true);
    return true;
  }
  takeFireItem(id: string, cancel = false): boolean {
    const f = this.fire(id);
    const result = this.buildings.quickTransfer(
      id,
      "container",
      cancel ? 0 : 1,
    );
    if (result.ok) {
      if (cancel) f.job = null;
      this.onChange(true);
    }
    return result.ok;
  }
  fillWater(slot: number, inWater: boolean): boolean {
    if (
      !this.canAct() ||
      !inWater ||
      this.dead ||
      this.inventory.isLocked(slot) ||
      this.inventory.get(slot)?.itemId !== "water-container"
    )
      return false;
    const ok = this.inventory.atomic((d) => {
      d.slots[slot]!.itemId = "dirty-water";
      d.slots[slot]!.metadata = { charges: 3 };
      return true;
    }, false).ok;
    if (ok) this.onChange(true);
    return ok;
  }
  private takeOne(itemId: string): boolean {
    return this.inventory.atomic((d) => {
      const i = d.slots.findIndex(
        (a, i) => i < 36 && a?.itemId === itemId && !this.inventory.isLocked(i),
      );
      if (i < 0) return false;
      if (--d.slots[i]!.quantity === 0) d.slots[i] = null;
      return true;
    }, false).ok;
  }
  bindBed(id: string): boolean {
    const p = this.buildings.get(id);
    if (
      !this.canAct() ||
      this.dead ||
      p?.type !== "sleeping-bag" ||
      !this.buildings.isSupported(id)
    )
      return false;
    this.state.respawnId = id;
    this.onChange(true);
    this.onMessage("Sleeping bag bound. Your next journey begins here.");
    return true;
  }
  respawnPosition(): Vec3 | undefined {
    const p = this.state.respawnId
      ? this.buildings.get(this.state.respawnId)
      : null;
    return p?.type === "sleeping-bag" && this.buildings.isSupported(p.id)
      ? [...p.position]
      : undefined;
  }
  takeDamage(amount: number, reason: string, position: Vec3): boolean {
    if (this.dead || !Number.isFinite(amount) || amount <= 0) return false;
    this.stats.health = Math.max(0, this.stats.health - amount);
    this.damageRecovery = 6;
    this.cancelUse();
    this.onMessage(`${reason} · −${Math.round(amount)} health`);
    if (this.stats.health === 0) this.die(position, reason);
    else this.onChange(true);
    return true;
  }
  die(position: Vec3, reason = "The wilderness"): void {
    if (this.dead) return;
    this.cancelUse();
    this.crafting.restore(emptyCrafting());
    const inventory = this.inventory.snapshot();
    const corpse = inventory.slots.some(Boolean)
      ? this.buildings.createLoot(position, inventory)
      : null;
    const empty = emptyInventory();
    empty.nextId = inventory.nextId;
    empty.recovery = inventory.recovery;
    this.inventory.restore(empty);
    this.stats.health = 0;
    this.state.dead = true;
    this.state.deathPosition = [...position];
    this.state.deathReason = reason;
    this.state.corpseId = corpse;
    this.buildings.touch();
    this.onChange(true);
    this.onDeath();
  }
  respawn(): void {
    if (!this.dead) return;
    this.stats.reset();
    this.stats.health = this.config.respawnHealth;
    this.stats.stamina = this.config.respawnStamina;
    this.stats.bodyTemperature = this.config.respawnTemperature;
    this.stats.hunger = this.config.respawnHunger;
    this.stats.thirst = this.config.respawnThirst;
    this.effects.clear();
    this.state.dead = false;
    this.state.life++;
    this.onChange(true);
  }
}
