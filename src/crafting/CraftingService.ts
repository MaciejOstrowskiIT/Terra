import {
  InventoryService,
  CURSOR_SLOT,
  makeItem,
  type OperationResult,
} from "../inventory/InventoryService";
import { itemRegistry } from "../items/ItemRegistry";
import { recipeRegistry, type CraftingRecipe } from "./RecipeRegistry";
export interface CraftingJob {
  id: number;
  recipeId: string;
  quantity: number;
  startedAt: number;
  finishAt: number;
  /** Persist the multiplier captured at enqueue; old jobs implicitly used 1. */
  speed?: number;
  owner?: string;
  inputs: {
    slot: number;
    uid: string;
    quantity: number;
  }[];
  outputs: {
    slot: number;
    quantity: number;
  }[];
}
export interface CraftingState {
  nextId: number;
  jobs: CraftingJob[];
}
export const emptyCrafting = (): CraftingState => ({ nextId: 1, jobs: [] });
const copyJob = (j: CraftingJob): CraftingJob => ({
  ...j,
  inputs: j.inputs.map((i) => ({ ...i })),
  outputs: j.outputs.map((o) => ({ ...o })),
});
/** Reserve ingredients in place and reserve output capacity. Cancellation only
 * releases reservations. Completion consumes and produces in one save boundary. */
export class CraftingService {
  private state = emptyCrafting();
  revision = 0;
  canCraft: () => boolean = () => true;
  station = "none";
  inputSlots = Array.from({ length: 36 }, (_, i) => i);
  outputSlots = Array.from({ length: 36 }, (_, i) => i);
  requirement: (recipe: CraftingRecipe) => string | undefined = () => undefined;
  onChange: () => void = () => {};
  onComplete: (name: string, quantity: number) => void = () => {};
  onCommitted: (job: CraftingJob, recipe: CraftingRecipe) => void = () => {};
  speed: () => number = () => 1;
  owner: () => string | undefined = () => undefined;
  constructor(
    readonly inventory: InventoryService,
    readonly clock: () => number = Date.now,
  ) {
    inventory.isLocked = (slot) => this.isLocked(slot);
  }
  get jobs(): readonly CraftingJob[] {
    return this.state.jobs.map(copyJob);
  }
  snapshot(): CraftingState {
    return { nextId: this.state.nextId, jobs: this.state.jobs.map(copyJob) };
  }
  isLocked(slot: number): boolean {
    return this.state.jobs.some(
      (j) =>
        j.inputs.some((i) => i.slot === slot) ||
        j.outputs.some((o) => o.slot === slot),
    );
  }
  available(id: string): number {
    let total = 0;
    for (const slot of this.inputSlots) {
      const a = this.inventory.get(slot);
      if (
        a?.itemId !== id ||
        this.state.jobs.some((j) => j.outputs.some((o) => o.slot === slot))
      )
        continue;
      total += a.quantity - this.reserved(slot);
    }
    return total;
  }
  private reserved(slot: number): number {
    return this.state.jobs.reduce(
      (n, j) =>
        n +
        j.inputs
          .filter((i) => i.slot === slot)
          .reduce((s, i) => s + i.quantity, 0),
      0,
    );
  }
  preview(
    recipeId: string,
    quantity: number,
    now = this.clock(),
  ): {
    ok: boolean;
    error?: string;
    job?: CraftingJob;
  } {
    if (!this.canCraft())
      return {
        ok: false,
        error: "Crafting is unavailable while dead or saving is unavailable.",
      };
    const recipe = recipeRegistry.get(recipeId);
    if (
      !recipe ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 10
    )
      return { ok: false, error: "Choose a quantity from 1 to 10." };
    if (this.state.jobs.length >= 8)
      return { ok: false, error: "Crafting queue is full (8 jobs)." };
    if (this.inventory.get(CURSOR_SLOT))
      return { ok: false, error: "Place your held stack before crafting." };
    const locked = this.requirement(recipe);
    if (locked) return { ok: false, error: locked };
    if (recipe.station !== this.station)
      return { ok: false, error: "A crafting station is required." };
    const inputs: CraftingJob["inputs"] = [],
      outputs: CraftingJob["outputs"] = [];
    for (const ingredient of recipe.ingredients) {
      let need = ingredient.quantity * quantity;
      for (const slot of this.inputSlots) {
        if (need <= 0) break;
        const a = this.inventory.get(slot);
        if (
          a?.itemId !== ingredient.itemId ||
          this.state.jobs.some((j) => j.outputs.some((o) => o.slot === slot))
        )
          continue;
        const reserved =
            this.reserved(slot) +
            inputs
              .filter((i) => i.slot === slot)
              .reduce((s, i) => s + i.quantity, 0),
          n = Math.min(need, a.quantity - reserved);
        if (n > 0) {
          inputs.push({ slot, uid: a.uid, quantity: n });
          need -= n;
        }
      }
      if (need)
        return {
          ok: false,
          error: `Missing ${need} ${itemRegistry.get(ingredient.itemId)?.name ?? ingredient.itemId}.`,
        };
    }
    const output = itemRegistry.get(recipe.output.itemId);
    if (!output) return { ok: false, error: "Unknown output item." };
    let left = recipe.output.quantity * quantity;
    const priority = (slot: number): number => {
      const item = this.inventory.get(slot);
      if (
        item?.itemId === output.id &&
        !item.metadata &&
        item.durability === undefined &&
        item.quantity < output.maxStack
      )
        return 0;
      if (!item) return 1;
      const consumed = inputs
        .filter((input) => input.slot === slot)
        .reduce((sum, input) => sum + input.quantity, 0);
      return consumed === item.quantity ? 2 : 3;
    };
    const candidates = [...this.outputSlots].sort(
      (a, b) => priority(a) - priority(b),
    );
    for (const slot of candidates) {
      if (this.isLocked(slot)) continue;
      const a = this.inventory.get(slot),
        consumed = inputs
          .filter((i) => i.slot === slot)
          .reduce((s, i) => s + i.quantity, 0);
      let capacity = 0;
      if (!a || consumed === a.quantity) capacity = output.maxStack;
      else if (
        a.itemId === output.id &&
        !a.durability &&
        !a.metadata &&
        !consumed
      )
        capacity = output.maxStack - a.quantity;
      if (capacity > 0) {
        const n = Math.min(left, capacity);
        outputs.push({ slot, quantity: n });
        left -= n;
        if (!left) break;
      }
    }
    if (left)
      return {
        ok: false,
        error: "Inventory full. Free output space before crafting.",
      };
    const startedAt = Math.max(now, this.state.jobs.at(-1)?.finishAt ?? now);
    return {
      ok: true,
      job: {
        id: this.state.nextId,
        recipeId,
        quantity,
        startedAt,
        finishAt:
          startedAt +
          (recipe.craftTime * quantity * 1000) /
            Math.max(1, Math.min(3, this.speed())),
        speed: Math.max(1, Math.min(3, this.speed())),
        owner: this.owner(),
        inputs,
        outputs,
      },
    };
  }
  enqueue(recipeId: string, quantity = 1, now = this.clock()): OperationResult {
    this.update(now);
    const plan = this.preview(recipeId, quantity, now);
    if (!plan.ok || !plan.job) return plan;
    this.state.jobs.push(plan.job);
    this.state.nextId++;
    this.changed();
    return { ok: true };
  }
  cancel(id: number, now = this.clock()): OperationResult {
    this.update(now);
    const index = this.state.jobs.findIndex((j) => j.id === id);
    if (index < 0) return { ok: false, error: "This craft already completed." };
    this.state.jobs.splice(index, 1);
    for (let i = index; i < this.state.jobs.length; i++) {
      const j = this.state.jobs[i],
        duration = j.finishAt - j.startedAt;
      j.startedAt = i === 0 ? now : this.state.jobs[i - 1].finishAt;
      j.finishAt = j.startedAt + duration;
    }
    this.changed();
    return { ok: true };
  }
  update(now = this.clock()): void {
    if (
      !this.canCraft() ||
      !this.state.jobs.length ||
      this.state.jobs[0].finishAt > now
    )
      return;
    const completed: {
        name: string;
        quantity: number;
        job: CraftingJob;
        recipe: CraftingRecipe;
      }[] = [],
      next = this.snapshot();
    const result = this.inventory.atomic((d) => {
      while (next.jobs.length && next.jobs[0].finishAt <= now) {
        const j = next.jobs.shift()!,
          r = recipeRegistry.get(j.recipeId)!;
        for (const p of j.inputs) {
          const a = d.slots[p.slot];
          if (!a || a.uid !== p.uid || a.quantity < p.quantity) return false;
          a.quantity -= p.quantity;
          if (!a.quantity) d.slots[p.slot] = null;
        }
        for (const p of j.outputs) {
          const a = d.slots[p.slot];
          if (a) {
            if (
              a.itemId !== r.output.itemId ||
              a.quantity + p.quantity > itemRegistry.get(a.itemId)!.maxStack
            )
              return false;
            a.quantity += p.quantity;
          } else d.slots[p.slot] = makeItem(d, r.output.itemId, p.quantity);
        }
        completed.push({
          job: j,
          recipe: r,
          name: r.name,
          quantity: j.quantity * r.output.quantity,
        });
      }
      return true;
    }, false);
    if (!result.ok) return;
    this.state = next;
    for (const r of completed) this.onCommitted(r.job, r.recipe);
    this.changed();
    for (const r of completed) this.onComplete(r.name, r.quantity);
  }
  restore(raw: unknown): void {
    this.state = emptyCrafting();
    this.revision++;
    if (!raw || typeof raw !== "object") return;
    const v = raw as CraftingState;
    if (!Array.isArray(v.jobs)) return;
    // Validate persisted reservations in place: ordinary inventory moves may
    // change which free slot a newly planned job would choose after reload.
    for (const j of v.jobs.slice(0, 8)) {
      if (
        !j ||
        !Number.isSafeInteger(j.id) ||
        j.id < 1 ||
        this.state.jobs.some((a) => a.id === j.id) ||
        !Number.isSafeInteger(j.quantity) ||
        j.quantity < 1 ||
        j.quantity > 10 ||
        !Number.isFinite(j.startedAt) ||
        j.startedAt < 0 ||
        !Number.isFinite(j.finishAt)
      )
        continue;
      const r = recipeRegistry.get(j.recipeId),
        previous = this.state.jobs.at(-1);
      if (
        !r ||
        (j.speed !== undefined &&
          (!Number.isFinite(j.speed) || j.speed < 1 || j.speed > 3)) ||
        (j.owner !== undefined &&
          (typeof j.owner !== "string" || j.owner.length > 128)) ||
        Math.abs(
          j.finishAt -
            j.startedAt -
            (r.craftTime * j.quantity * 1000) / (j.speed ?? 1),
        ) > 0.01 ||
        (previous && j.startedAt < previous.finishAt) ||
        !Array.isArray(j.inputs) ||
        !Array.isArray(j.outputs) ||
        j.inputs.length > 36 ||
        j.outputs.length > 36
      )
        continue;
      const ingredientTotals = new Map<string, number>(),
        inputSlots = new Set<number>(),
        outputSlots = new Set<number>();
      let valid = true,
        outputTotal = 0;
      for (const p of j.inputs) {
        if (
          !p ||
          !Number.isInteger(p.slot) ||
          !this.inputSlots.includes(p.slot) ||
          inputSlots.has(p.slot) ||
          !Number.isSafeInteger(p.quantity) ||
          p.quantity <= 0
        ) {
          valid = false;
          break;
        }
        const a = this.inventory.get(p.slot);
        if (
          !a ||
          a.uid !== p.uid ||
          a.quantity < this.reserved(p.slot) + p.quantity ||
          this.state.jobs.some((job) =>
            job.outputs.some((o) => o.slot === p.slot),
          )
        ) {
          valid = false;
          break;
        }
        ingredientTotals.set(
          a.itemId,
          (ingredientTotals.get(a.itemId) ?? 0) + p.quantity,
        );
        inputSlots.add(p.slot);
      }
      if (
        !valid ||
        ingredientTotals.size !== r.ingredients.length ||
        r.ingredients.some(
          (i) => ingredientTotals.get(i.itemId) !== i.quantity * j.quantity,
        )
      )
        continue;
      const d = itemRegistry.get(r.output.itemId)!;
      for (const p of j.outputs) {
        if (
          !p ||
          !Number.isInteger(p.slot) ||
          !this.outputSlots.includes(p.slot) ||
          outputSlots.has(p.slot) ||
          !Number.isSafeInteger(p.quantity) ||
          p.quantity <= 0 ||
          p.quantity > d.maxStack ||
          this.isLocked(p.slot)
        ) {
          valid = false;
          break;
        }
        const a = this.inventory.get(p.slot),
          consumed = j.inputs
            .filter((i) => i.slot === p.slot)
            .reduce((n, i) => n + i.quantity, 0);
        if (
          a &&
          consumed !== a.quantity &&
          (a.itemId !== d.id ||
            a.metadata ||
            a.durability !== undefined ||
            a.quantity + p.quantity > d.maxStack)
        ) {
          valid = false;
          break;
        }
        outputTotal += p.quantity;
        outputSlots.add(p.slot);
      }
      if (valid && outputTotal === r.output.quantity * j.quantity) {
        this.state.jobs.push(copyJob(j));
        this.state.nextId = Math.max(this.state.nextId, j.id + 1);
      }
    }
    if (Number.isSafeInteger(v.nextId) && v.nextId >= this.state.nextId)
      this.state.nextId = v.nextId;
  }
  private changed(): void {
    this.revision++;
    this.onChange();
  }
}
