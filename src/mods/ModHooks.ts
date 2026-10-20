import type { Environment } from "../survival/SurvivalService";
import type { DamageEvent } from "../combat/CombatTypes";
import type { ModAPI } from "./ModTypes";

type Handlers = {
  environment: Parameters<ModAPI["hooks"]["environment"]>[0];
  damage: Parameters<ModAPI["hooks"]["damage"]>[0];
  worldLoaded: Parameters<ModAPI["hooks"]["worldLoaded"]>[0];
};
interface Entry<T> {
  owner: string;
  handler: T;
  disabled: boolean;
}

/** Exceptions/invalid outputs disable only that hook for the current session. */
export class ModHooks {
  private environmentHandlers: Entry<Handlers["environment"]>[] = [];
  private damageHandlers: Entry<Handlers["damage"]>[] = [];
  private worldHandlers: Entry<Handlers["worldLoaded"]>[] = [];
  on<K extends keyof Handlers>(
    kind: K,
    owner: string,
    handler: Handlers[K],
  ): void {
    if (typeof handler !== "function")
      throw new Error("A mod hook must be a function.");
    const list =
      kind === "environment"
        ? this.environmentHandlers
        : kind === "damage"
          ? this.damageHandlers
          : this.worldHandlers;
    (list as Entry<Handlers[K]>[]).push({ owner, handler, disabled: false });
  }
  private failed(entry: Entry<unknown>, error: unknown): void {
    entry.disabled = true;
    console.error(`[Mods] Hook disabled in ${entry.owner}:`, error);
  }
  environment(input: Environment): Environment {
    let result = input;
    for (const entry of this.environmentHandlers)
      if (!entry.disabled) {
        try {
          const next = entry.handler(structuredClone(result));
          const numbers = [
            "temperature",
            "heat",
            "windChill",
            "weatherWetting",
            "temperatureResponse",
          ] as const;
          const flags = [
            "sheltered",
            "inWater",
            "moving",
            "sprinting",
            "roofed",
          ] as const;
          if (
            !next ||
            numbers.some(
              (k) =>
                next[k] !== undefined &&
                (typeof next[k] !== "number" ||
                  !Number.isFinite(next[k]) ||
                  Math.abs(next[k]!) > 1e4),
            ) ||
            !Number.isFinite(next.temperature) ||
            !Number.isFinite(next.heat) ||
            flags.some(
              (k) => next[k] !== undefined && typeof next[k] !== "boolean",
            ) ||
            ["sheltered", "inWater", "moving", "sprinting"].some(
              (k) => typeof next[k as keyof Environment] !== "boolean",
            )
          )
            throw new Error("Invalid environment hook result.");
          // Location/movement come from the player controller, never from a mod modifier.
          result = {
            ...result,
            ...next,
            position: input.position,
            moving: input.moving,
            sprinting: input.sprinting,
          };
        } catch (error) {
          this.failed(entry, error);
        }
      }
    return result;
  }
  damage(input: number, event: DamageEvent): number {
    let result = input;
    for (const entry of this.damageHandlers)
      if (!entry.disabled) {
        try {
          const next = entry.handler(result, structuredClone(event));
          if (!Number.isFinite(next) || next < 0 || next > 1e5)
            throw new Error("Damage must be finite, between 0 and 100000.");
          result = next;
        } catch (error) {
          this.failed(entry, error);
        }
      }
    return result;
  }
  worldLoaded(seed: string): void {
    for (const entry of this.worldHandlers)
      if (!entry.disabled) {
        try {
          entry.handler(Object.freeze({ seed }));
        } catch (error) {
          this.failed(entry, error);
        }
      }
  }
  clear(): void {
    this.environmentHandlers = [];
    this.damageHandlers = [];
    this.worldHandlers = [];
  }
  replaceWith(other: ModHooks): void {
    this.environmentHandlers = [...other.environmentHandlers];
    this.damageHandlers = [...other.damageHandlers];
    this.worldHandlers = [...other.worldHandlers];
  }
}
export const modHooks = new ModHooks();
