import type {
  CraftingService,
  CraftingJob,
} from "../../../../crafting/CraftingService";
import { recipeRegistry } from "../../../../crafting/RecipeRegistry";
import { ITEMS } from "../../../../items/ItemRegistry";

export interface CraftingSelection {
  recipe: string;
  category: string;
  search: string;
  quantity: number;
}
export interface CraftRecipeView {
  id: string;
  name: string;
  icon: string;
  category: string;
  seconds: string;
}
export interface CraftingView {
  recipes: CraftRecipeView[];
  recipe: string;
  category: string;
  quantity: number;
  detail: {
    name: string;
    icon: string;
    description: string;
    seconds: string;
    ingredients: {
      id: string;
      name: string;
      icon: string;
      have: number;
      need: number;
    }[];
  } | null;
  canCraft: boolean;
  reason: string;
}
export interface QueueView {
  id: number;
  name: string;
  icon: string;
  quantity: number;
  fraction: number;
  time: string;
}

export function createCraftingView(
  crafting: CraftingService,
  speed: number,
  selection: CraftingSelection,
): CraftingView {
  const recipes = recipeRegistry
    .all()
    .filter(
      (r) =>
        r.station === "none" &&
        (selection.category === "all" || r.category === selection.category) &&
        r.name.toLowerCase().includes(selection.search.toLowerCase()),
    );
  const recipe = recipes.find((r) => r.id === selection.recipe) ?? recipes[0];
  const quantity =
    recipe && recipe.id !== selection.recipe ? 1 : selection.quantity;
  const q = Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 0;
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
  const definition = recipe ? ITEMS[recipe.output.itemId] : undefined;
  const plan =
    recipe && definition
      ? crafting.preview(recipe.id, quantity)
      : { ok: false, error: "No matching recipe." };
  return {
    recipes: recipes.map((r) => ({
      id: r.id,
      name: r.name,
      icon: ITEMS[r.output.itemId]?.icon ?? "unknown",
      category: r.category,
      seconds: (r.craftTime / safeSpeed).toFixed(1),
    })),
    recipe: recipe?.id ?? selection.recipe,
    category: selection.category,
    quantity,
    detail:
      recipe && definition
        ? {
            name: recipe.name,
            icon: definition.icon,
            description: definition.description,
            seconds: ((recipe.craftTime * q) / safeSpeed).toFixed(1),
            ingredients: recipe.ingredients.map((i) => ({
              id: i.itemId,
              name: ITEMS[i.itemId]?.name ?? i.itemId,
              icon: ITEMS[i.itemId]?.icon ?? "unknown",
              have: crafting.available(i.itemId),
              need: i.quantity * q,
            })),
          }
        : null,
    canCraft: plan.ok,
    reason: plan.ok
      ? "Ingredients and output space are reserved while crafting."
      : (plan.error ?? "Cannot craft."),
  };
}

export function createQueueView(
  jobs: readonly CraftingJob[],
  now: number,
): QueueView[] {
  return jobs.map((job) => {
    const recipe = recipeRegistry.get(job.recipeId);
    const duration = job.finishAt - job.startedAt;
    return {
      id: job.id,
      name: recipe?.name ?? job.recipeId,
      icon: recipe
        ? (ITEMS[recipe.output.itemId]?.icon ?? "unknown")
        : "unknown",
      quantity: job.quantity,
      fraction:
        duration > 0
          ? Math.min(1, Math.max(0, (now - job.startedAt) / duration))
          : now >= job.finishAt
            ? 1
            : 0,
      time:
        now < job.startedAt
          ? `Queued · ${Math.ceil((job.startedAt - now) / 1000)}s until start`
          : `${Math.max(0, Math.ceil((job.finishAt - now) / 1000))}s remaining`,
    };
  });
}

/** Queue timing has its own subscription, so it never re-renders recipes/inputs. */
export class CraftingViewStore {
  private listeners = new Set<() => void>();
  private queueListeners = new Set<() => void>();
  private queue: QueueView[] = [];
  constructor(private view: CraftingView) {}
  getSnapshot = (): CraftingView => this.view;
  getQueueSnapshot = (): QueueView[] => this.queue;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  subscribeQueue = (listener: () => void): (() => void) => {
    this.queueListeners.add(listener);
    return () => {
      this.queueListeners.delete(listener);
    };
  };
  publish(view: CraftingView): void {
    const previous = this.view;
    if (
      view.recipes.length === previous.recipes.length &&
      view.recipes.every((r, i) => {
        const p = previous.recipes[i];
        return (
          r.id === p.id &&
          r.name === p.name &&
          r.icon === p.icon &&
          r.category === p.category &&
          r.seconds === p.seconds
        );
      })
    )
      view.recipes = previous.recipes;
    const d = view.detail,
      p = previous.detail;
    if (
      d &&
      p &&
      d.name === p.name &&
      d.icon === p.icon &&
      d.description === p.description &&
      d.seconds === p.seconds &&
      d.ingredients.length === p.ingredients.length &&
      d.ingredients.every((ingredient, i) => {
        const old = p.ingredients[i];
        return (
          ingredient.id === old.id &&
          ingredient.name === old.name &&
          ingredient.icon === old.icon &&
          ingredient.have === old.have &&
          ingredient.need === old.need
        );
      })
    )
      view.detail = p;
    if (
      view.recipes === previous.recipes &&
      view.detail === previous.detail &&
      view.recipe === previous.recipe &&
      view.category === previous.category &&
      Object.is(view.quantity, previous.quantity) &&
      view.canCraft === previous.canCraft &&
      view.reason === previous.reason
    )
      return;
    this.view = view;
    for (const listener of this.listeners) listener();
  }
  tick(jobs: readonly CraftingJob[], now: number): void {
    if (!jobs.length && !this.queue.length) return;
    const next = createQueueView(jobs, now);
    if (
      next.length === this.queue.length &&
      next.every((j, i) => {
        const previous = this.queue[i];
        return (
          j.id === previous.id &&
          j.name === previous.name &&
          j.icon === previous.icon &&
          j.quantity === previous.quantity &&
          j.fraction === previous.fraction &&
          j.time === previous.time
        );
      })
    )
      return;
    this.queue = next;
    for (const listener of this.queueListeners) listener();
  }
}
