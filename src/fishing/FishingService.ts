import {
  fishRegistry,
  rodRegistry,
  baitRegistry,
  type FishDefinition,
  type RodDefinition,
  type BaitDefinition,
} from "./FishingRegistry.ts";
import { hashSeed } from "../utils/SeededRandom";
import type { InventoryService } from "../inventory/InventoryService";
import { addToDraft } from "../inventory/InventoryService";
import type { WaterSample } from "../water/WaterVolumeSystem";
export interface FishingProgress {
  castSequence: number;
  catches: number;
}
export interface FishingEnvironment {
  water: WaterSample;
  temperature: number;
  hour: number;
  rain: number;
}
export function fishWeight(
  f: FishDefinition,
  e: FishingEnvironment,
  b: BaitDefinition,
): number {
  if (
    !f.waterTypes.includes(e.water.waterType) ||
    e.water.depth < f.minDepth ||
    e.water.depth > f.maxDepth ||
    e.temperature < f.temperature[0] ||
    e.temperature > f.temperature[1]
  )
    return 0;
  const dawn = (e.hour >= 4 && e.hour <= 8) || (e.hour >= 17 && e.hour <= 20);
  return (
    f.rarity *
    f.bite *
    (dawn ? f.dawnBonus : 1) *
    (e.rain > 0.2 ? f.rainBonus : 1) *
    (b.species.length && !b.species.includes(f.id) ? 0.3 : 1) *
    (f.baits.includes(b.id) ? b.biteMultiplier : 0.5)
  );
}
export class FishingService {
  phase:
    "idle" | "charging" | "flying" | "waiting" | "bite" | "reeling" | "reward" =
    "idle";
  charge = 0;
  tension = 0;
  progress = 0;
  elapsed = 0;
  message = "";
  fish: FishDefinition | null = null;
  private delay = 0;
  private slack = 0;
  private rod?: RodDefinition;
  private uid = "";
  private seedValue = 0;
  private baitItemId = "";
  private baitConsumed = false;
  onChange: () => void = () => {};
  onCatch: (sequence: number) => void = () => {};
  constructor(
    readonly inventory: InventoryService,
    readonly state: () => FishingProgress,
    readonly seed: () => string,
  ) {}
  start(itemId: string, uid: string): boolean {
    const r = rodRegistry.all().find((r) => r.itemId === itemId);
    if (!r || this.phase !== "idle") return false;
    this.rod = r;
    this.uid = uid;
    this.charge = 0;
    this.phase = "charging";
    this.message = "Hold LMB to charge · release to cast";
    return true;
  }
  get range(): number {
    return (this.rod?.range ?? 24) * (0.2 + 0.8 * this.charge);
  }
  cast(e: FishingEnvironment): boolean {
    if (this.phase !== "charging" || !this.rod || !e.water.isInside) {
      this.cancel("Aim at open water.");
      return false;
    }
    const bait = baitRegistry
      .all()
      .find((b) => this.inventory.count(b.itemId) > 0);
    if (!bait) {
      this.cancel("Craft fishing bait first.");
      return false;
    }
    const candidates = fishRegistry
      .all()
      .map((f) => ({ f, w: fishWeight(f, e, bait) }))
      .filter((a) => a.w > 0);
    // Casting only requires equipment; it does not consume any resources.
    const validEquipment = this.inventory.atomic((d) => {
      const rod = d.slots.find(
        (a, i) => a?.uid === this.uid && !this.inventory.isLocked(i),
      );
      return Boolean(
        rod &&
        typeof rod.durability === "number" &&
        rod.durability > 0 &&
        d.slots.some(
          (a, i) =>
            a?.itemId === bait.itemId &&
            a.quantity > 0 &&
            !this.inventory.isLocked(i),
        ) &&
        d.slots.some(
          (a, i) =>
            a?.itemId === "fishing-line" &&
            a.quantity > 0 &&
            !this.inventory.isLocked(i),
        ),
      );
    });
    if (!validEquipment.ok) {
      this.cancel("Need an intact rod, fishing line and bait.");
      return false;
    }
    this.baitItemId = bait.itemId;
    this.baitConsumed = false;
    this.seedValue =
      hashSeed(`${this.seed()}:fishing:${++this.state().castSequence}`) /
      4294967296;
    let choice = this.seedValue * candidates.reduce((s, c) => s + c.w, 0);
    this.fish = null;
    for (const c of candidates) {
      choice -= c.w;
      if (choice <= 0) {
        this.fish = c.f;
        break;
      }
    }
    this.delay =
      5 + ((1 - this.seedValue) * 12) / Math.max(0.25, bait.biteMultiplier);
    this.elapsed = 0;
    this.progress = this.tension = this.slack = 0;
    this.phase = "flying";
    this.message = "Casting…";
    this.onChange();
    return true;
  }
  private roll(salt: string): number {
    return (
      hashSeed(`${this.seed()}:fishing:${this.state().castSequence}:${salt}`) /
      4294967296
    );
  }

  private consumeItem(itemId: string): boolean {
    return this.inventory.atomic((d) => {
      const index = d.slots.findIndex(
        (a, i) =>
          a?.itemId === itemId && a.quantity > 0 && !this.inventory.isLocked(i),
      );
      if (index < 0) return false;
      const slot = d.slots[index]!;
      slot.quantity--;
      if (slot.quantity === 0) d.slots[index] = null;
      return true;
    }).ok;
  }

  private loseBait(chance = 1): void {
    if (this.baitConsumed || this.roll(`bait:${chance}`) >= chance) return;
    if (this.consumeItem(this.baitItemId)) this.baitConsumed = true;
  }

  private damageRod(): void {
    if (!this.rod) return;
    this.inventory.atomic((d) => {
      const rod = d.slots.find(
        (a, i) => a?.uid === this.uid && !this.inventory.isLocked(i),
      );
      if (!rod || typeof rod.durability !== "number") return false;
      rod.durability = Math.max(0, rod.durability - this.rod!.wear);
      return true;
    });
  }

  cancel(message = "Fishing canceled."): void {
    this.phase = "idle";
    this.charge = 0;
    this.fish = null;
    this.message = message;
  }
  step(dt: number, held: boolean): void {
    if (this.phase === "idle") return;
    this.elapsed += dt;
    if (this.phase === "charging") {
      this.charge = Math.min(
        1,
        this.charge + dt / (this.rod?.chargeTime ?? 1.5),
      );
      return;
    }
    if (this.phase === "flying" && this.elapsed >= 0.65) {
      this.phase = "waiting";
      this.elapsed = 0;
      this.message = "Watch the bobber…";
    }
    if (this.phase === "waiting" && this.elapsed >= this.delay) {
      if (!this.fish) {
        this.cancel(
          "No fish are biting here. Try a deeper spot or different water.",
        );
        return;
      }
      this.loseBait(0.35);
      this.phase = "bite";
      this.elapsed = 0;
      this.message = "BITE! Hold LMB to hook";
    }
    if (this.phase === "bite") {
      if (held) {
        this.damageRod();
        this.phase = "reeling";
        this.elapsed = 0;
        this.message = "Reel with LMB · release to reduce tension";
      } else if (this.elapsed > 2) {
        this.loseBait(0.7);
        this.cancel("Missed the bite.");
      }
    }
    if (this.phase === "reeling") {
      const resistance =
        (this.fish?.resistance ?? 0.4) *
        (1 + 0.25 * Math.sin(this.elapsed * 2.2 + this.seedValue * 6));
      this.tension = Math.max(
        0,
        this.tension +
          dt *
            (held
              ? (0.18 + resistance * 0.2) / (this.rod?.strength ?? 1)
              : -0.5),
      );
      this.progress = Math.max(
        0,
        this.progress + dt * (held ? 0.19 / (0.7 + resistance) : -0.035),
      );
      this.slack = held ? 0 : this.slack + dt;
      if (this.tension >= 1) {
        this.loseBait();
        this.consumeItem("fishing-line");
        this.cancel("The line snapped! Release LMB more often.");
        return;
      }
      if (this.slack > 5 || this.elapsed > 45) {
        this.loseBait();
        this.cancel("The fish escaped.");
        return;
      }
      if (this.progress >= 1) {
        this.loseBait();
        this.phase = "reward";
        this.message = "Caught! LMB to collect if your pack was full.";
        this.claim();
      }
    }
    if (this.phase === "reward" && held) this.claim();
  }
  private claim(): void {
    const fish = this.fish;
    if (!fish) return;
    if (
      !this.inventory.atomic(
        (d) =>
          addToDraft(d, fish.itemId, 1, undefined, this.inventory.isLocked) ===
          0,
      ).ok
    ) {
      this.message = "Pack full · make room, then LMB to collect";
      return;
    }
    this.state().catches++;
    this.onCatch(this.state().castSequence);
    this.onChange();
    this.cancel(`Caught ${fish.name}! Cook it at a campfire.`);
  }
}
