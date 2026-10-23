import {
  attributeKeys,
  skillRegistry,
  perkRegistry,
  progressionModifiers,
  type Bonuses,
} from "./ProgressionRegistry";

export interface ProgressionState {
  version: 1;
  xp: Record<string, number>;
  perks: Record<string, number>;
  /** Persist bounded receipts and rate windows in the same transaction as inventory. */
  receipts: string[];
  budgets: Record<string, { start: number; xp: number }>;
  movement: { endurance: number; swimming: number };
  buildCells: { id: string; at: number }[];
}
export const emptyProgression = (): ProgressionState => ({
  version: 1,
  xp: {},
  perks: {},
  receipts: [],
  budgets: {},
  movement: { endurance: 0, swimming: 0 },
  buildCells: [],
});
/** XP is cumulative; precomputed nonlinear cost increases smoothly from 100 to ~22k. */
export const XP_THRESHOLDS: readonly number[] = Object.freeze(
  Array.from({ length: 100 }, (_, i) => {
    let total = 0;
    for (let n = 1; n <= i; n++) total += Math.floor(75 + 25 * n ** 1.45);
    return total;
  }),
);
export function skillLevel(xp: number): number {
  let lo = 0,
    hi = 99;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (xp >= XP_THRESHOLDS[mid]) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}
export interface XPEvent {
  activity: string;
  skill: string;
  xp: number;
  level: number;
  at: number;
  source: string;
}
export interface ProgressionTelemetry {
  metrics: {
    awarded: number;
    duplicate: number;
    limited: number;
    rejected: number;
    levelUps: number;
  };
  events: XPEvent[];
}
export class ProgressionService {
  private state = emptyProgression();
  revision = 0;
  readonly events: XPEvent[] = [];
  readonly metrics = {
    awarded: 0,
    duplicate: 0,
    limited: 0,
    rejected: 0,
    levelUps: 0,
  };
  private listeners = new Set<() => void>();
  onChange: () => void = () => {};
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  snapshot(): ProgressionState {
    return structuredClone(this.state);
  }
  get level(): number {
    let gained = 0;
    for (const d of skillRegistry.all()) gained += this.levelOf(d.id) - 1;
    return Math.min(50, 1 + Math.floor(gained / 3));
  }
  get points(): number {
    let spent = 0;
    for (const [id, rank] of Object.entries(this.state.perks))
      spent += rank * (perkRegistry.get(id)?.cost ?? 1);
    return Math.max(0, this.level - 1 - spent);
  }
  xpOf(id: string): number {
    return this.state.xp[id] ?? 0;
  }
  levelOf(id: string): number {
    return skillLevel(this.xpOf(id));
  }
  rank(id: string): number {
    return this.state.perks[id] ?? 0;
  }
  restore(raw: unknown, telemetry?: ProgressionTelemetry): void {
    this.state = emptyProgression();
    this.events.length = 0;
    for (const k of Object.keys(this.metrics) as (keyof typeof this.metrics)[])
      this.metrics[k] = telemetry?.metrics[k] ?? 0;
    const v = raw as Partial<ProgressionState> | undefined;
    const finite = (n: unknown, max: number) =>
      typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max;
    if (v?.version === 1) {
      for (const [id, xp] of Object.entries(v.xp ?? {}).slice(0, 256))
        if (finite(xp, XP_THRESHOLDS[99])) this.state.xp[id] = Math.floor(xp);
      // Keep unknown namespaced mod skills/perks so removing a mod does not destroy its save.
      const pending = Object.entries(v.perks ?? {}).slice(0, 256);
      for (let i = 0; i < pending.length; i++)
        for (const [id, rank] of pending) {
          const d = perkRegistry.get(id);
          if (
            this.rank(id) ||
            !Number.isInteger(rank) ||
            rank < 1 ||
            rank > (d?.ranks ?? 10)
          )
            continue;
          if (
            d &&
            (this.levelOf(d.skill) < d.level ||
              !d.prerequisites.every((r) => this.rank(r.id) >= r.rank))
          )
            continue;
          if (rank * (d?.cost ?? 1) <= this.points) this.state.perks[id] = rank;
        }
      this.state.receipts = (Array.isArray(v.receipts) ? v.receipts : [])
        .filter((s): s is string => typeof s === "string" && s.length <= 512)
        .slice(-256);
      for (const [id, b] of Object.entries(v.budgets ?? {}).slice(0, 256))
        if (b && finite(b.start, 1e12) && finite(b.xp, 1200))
          this.state.budgets[id] = { ...b };
      for (const id of ["swimming", "endurance"] as const)
        if (finite(v.movement?.[id], 25))
          this.state.movement[id] = v.movement![id];
      this.state.buildCells = (Array.isArray(v.buildCells) ? v.buildCells : [])
        .filter(
          (b) =>
            b &&
            typeof b.id === "string" &&
            b.id.length < 100 &&
            finite(b.at, 1e12),
        )
        .slice(-128);
    }
    if (telemetry) this.events.push(...telemetry.events.slice(-64));
    this.changed(false);
  }
  /** Only domain code calls this with successful, validated activity. No network XP command exists. */
  award(activity: string, amount: number, source: string, now: number): number {
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 1000 ||
      !Number.isFinite(now) ||
      now < 0 ||
      !source ||
      source.length > 480
    ) {
      this.metrics.rejected++;
      return 0;
    }
    const receipt = activity + ":" + source;
    if (this.state.receipts.includes(receipt)) {
      this.metrics.duplicate++;
      return 0;
    }
    const skills = skillRegistry
      .all()
      .filter((d) => d.activities.includes(activity));
    if (!skills.length) return 0;
    this.state.receipts.push(receipt);
    if (this.state.receipts.length > 256) this.state.receipts.shift();
    const before = this.level;
    let total = 0;
    for (const d of skills) {
      let multiplier = d.xpScale;
      for (const m of progressionModifiers.all())
        if (!m.skill || m.skill === d.id) multiplier *= m.xpMultiplier;
      const b = this.state.budgets[d.id] ?? { start: now, xp: 0 };
      if (now >= b.start + 60) {
        b.start = now;
        b.xp = 0;
      }
      // A backwards clock cannot clear the persisted limit.
      const xp = Math.max(
        0,
        Math.min(
          Math.floor(amount * Math.min(10, multiplier)),
          1200 - b.xp,
          XP_THRESHOLDS[99] - this.xpOf(d.id),
        ),
      );
      this.state.budgets[d.id] = b;
      if (!xp) {
        this.metrics.limited++;
        continue;
      }
      b.xp += xp;
      this.state.xp[d.id] = this.xpOf(d.id) + xp;
      total += xp;
      this.events.push({
        activity,
        skill: d.id,
        xp,
        level: this.levelOf(d.id),
        at: now,
        source,
      });
      if (this.events.length > 64) this.events.shift();
    }
    this.metrics.awarded += total;
    this.metrics.levelUps += this.level - before;
    this.changed();
    return total;
  }
  /** Credit only real controller displacement, never input presses, falling, teleports or prediction replay. */
  travel(
    distance: number,
    swimming: boolean,
    sprinting: boolean,
    dt: number,
    now: number,
  ): void {
    if (
      !Number.isFinite(distance) ||
      !Number.isFinite(dt) ||
      dt <= 0 ||
      dt > 1 ||
      distance <= 0 ||
      distance > dt * 14 ||
      (!swimming && !sprinting)
    )
      return;
    const id = swimming ? "swimming" : "endurance";
    this.state.movement[id] += distance;
    if (this.state.movement[id] >= 25 - 1e-8) {
      this.state.movement[id] = Math.max(0, this.state.movement[id] - 25);
      this.award(id, 12, `${id}:${now.toFixed(6)}`, now);
    }
  }
  built(position: readonly number[], source: string, now: number): void {
    const id = position.map((n) => Math.floor(n / 4)).join(",");
    if (this.state.buildCells.some((c) => c.id === id && now < c.at + 600))
      return;
    this.state.buildCells.push({ id, at: now });
    if (this.state.buildCells.length > 128) this.state.buildCells.shift();
    this.award("building", 25, source, now);
  }
  perkLock(id: string): string | undefined {
    const d = perkRegistry.get(id);
    if (!d) return "Unknown perk";
    if (this.rank(id) >= d.ranks) return "Maximum rank";
    if (this.levelOf(d.skill) < d.level)
      return `${skillRegistry.get(d.skill)?.name} level ${d.level} required`;
    for (const r of d.prerequisites)
      if (this.rank(r.id) < r.rank)
        return `${perkRegistry.get(r.id)?.name} rank ${r.rank} required`;
    if (this.points < d.cost) return "Not enough perk points";
  }
  unlock(id: string): { ok: boolean; error?: string } {
    const error = this.perkLock(id);
    if (error) return { ok: false, error };
    this.state.perks[id] = this.rank(id) + 1;
    this.changed();
    return { ok: true };
  }
  bonuses(weaponSkill?: string): Bonuses {
    const result: Bonuses = {};
    const add = (b: Bonuses, factor: number) => {
      for (const k of attributeKeys)
        result[k] = (result[k] ?? 0) + (b[k] ?? 0) * factor;
    };
    for (const d of skillRegistry.all()) {
      // Weapon skill damage applies only to that weapon class.
      const b = { ...d.bonuses };
      if (b.damage && d.id !== weaponSkill) delete b.damage;
      add(b, this.levelOf(d.id) - 1);
    }
    for (const d of perkRegistry.all()) {
      const b = { ...d.bonuses };
      if (b.damage && d.skill !== weaponSkill) delete b.damage;
      add(b, this.rank(d.id));
    }
    for (const d of progressionModifiers.all())
      if (!d.skill || this.levelOf(d.skill) > 1) add(d.bonuses, 1);
    return result;
  }
  private changed(persist = true): void {
    this.revision++;
    if (persist) this.onChange();
    for (const listener of this.listeners) listener();
  }
}
