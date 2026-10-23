import type { CraftingJob } from "../crafting/CraftingService";
import type { CraftingRecipe } from "../crafting/RecipeRegistry";
import type { ResourceMutation } from "../persistence/WorldMutationStore";
import type { ProgressionService } from "./ProgressionService";
import type { AnimalRecord } from "../wildlife/WildlifeService";
import { weaponSkill } from "./CharacterAttributes";

export function resourceXP(
  p: ProgressionService,
  before: ResourceMutation | undefined,
  next: ResourceMutation,
  now: number,
): void {
  if (before?.removed || (before && next.health >= before.health)) return;
  const damage = Math.max(0, (before?.health ?? next.maxHealth) - next.health);
  if (!damage) return;
  p.award(
    next.kind === "tree"
      ? "woodcutting"
      : next.kind === "rock"
        ? "mining"
        : "foraging",
    Math.max(1, Math.min(50, Math.floor(damage / 3))),
    `${next.id}:${next.health}`,
    now,
  );
}
export function craftXP(
  p: ProgressionService,
  job: CraftingJob,
  recipe: CraftingRecipe,
  source: string,
  now: number,
): void {
  const activity =
    recipe.station !== "none" &&
    /smelt|forge|smith|furnace|kiln/.test(recipe.station + recipe.id)
      ? "smithing"
      : "crafting";
  p.award(
    activity,
    Math.min(300, Math.max(5, Math.floor(recipe.craftTime * 2)) * job.quantity),
    `${source}:${job.id}`,
    now,
  );
}
export function combatXP(
  p: ProgressionService,
  animal: AnimalRecord,
  damage: number,
  weapon: string,
  now: number,
): void {
  const life = `${animal.id}:${animal.generation}`;
  p.award(
    weaponSkill(weapon).slice(6),
    Math.max(1, Math.min(35, Math.floor(damage / 2))),
    `${life}:${animal.health}`,
    now,
  );
  if (animal.dead) p.award("hunting", 40, life, now);
}
