import { z } from "zod";
import type { WorldConfig } from "../world/types";
export const PROTOCOL_VERSION = 3;
// Network-only changes do not invalidate persisted gameplay catalogs/worlds.
export const SIMULATION_REVISION = "terra-stage20-1";
export const moveSchema = z
  .object({
    seq: z.number().int().min(1).max(0x7fffffff),
    x: z.number().finite().min(-1).max(1),
    z: z.number().finite().min(-1).max(1),
    yaw: z.number().finite().min(-10000).max(10000),
    pitch: z.number().finite().min(-1.55).max(1.55),
    jump: z.boolean(),
    sprint: z.boolean(),
    crouch: z.boolean(),
    ascend: z.boolean(),
    dive: z.boolean(),
    reel: z.boolean().optional(),
  })
  .strict();
export type MoveInput = z.infer<typeof moveSchema>;
export const idleMove = (): MoveInput => ({
  seq: 1,
  x: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  jump: false,
  sprint: false,
  crouch: false,
  ascend: false,
  dive: false,
});
export const joinSchema = z
  .object({
    protocol: z.literal(PROTOCOL_VERSION),
    revision: z.literal(SIMULATION_REVISION),
    content: z.string().length(64),
    token: z.string().min(40).max(128),
    name: z.string().trim().min(1).max(24),
  })
  .strict();
export interface WorldWelcome {
  testToolsAvailable?: boolean;
  playerId: string;
  config: WorldConfig;
  tickRate: number;
  patchRate: number;
  content: string;
  interpolationMs?: number;
  interestRadius?: number;
  interactionRadius?: number;
}
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  seq: number;
  tick: number;
  state: string;
  health: number;
  stamina: number;
  equipment: string;
  name: string;
  teleport?: number;
  speed?: number;
}
export interface SelfState extends Pose {
  vehicle?: { id: string; seat: number } | null;
  ladderCooldown?: number;
  attributes?: import("../progression/CharacterAttributes").CharacterAttributes;
  velocityX: number;
  velocityZ: number;
  velocityY: number;
  grounded: boolean;
  crouching: boolean;
  swimming: import("../player/Swimming").SwimmingMotion;
  ladderId: string | null;
  ladderPhase: "align" | "climb" | "top" | "bottom";
}
export const MAX_PENDING_INPUTS = 120;
const id = z.string().min(1).max(256),
  slot = z.number().int().min(0).max(39),
  quantity = z.number().int().min(1).max(200);
export const actionSchema = z
  .object({
    seq: z.number().int().min(1).max(0x7fffffff),
    command: z.discriminatedUnion("type", [
      z.object({ type: z.literal("vehicleEnter"), vehicle: id }).strict(),
      z.object({ type: z.literal("vehicleExit") }).strict(),
      z.object({ type: z.literal("vehiclePickup"), vehicle: id }).strict(),
      z
        .object({
          type: z.literal("testGrant"),
          item: id,
          quantity: z.number().int().min(1).max(10000),
        })
        .strict(),
      z
        .object({ type: z.literal("testFreeBuild"), enabled: z.boolean() })
        .strict(),
      z.object({ type: z.literal("unlockPerk"), perk: id }).strict(),
      z.object({ type: z.literal("harvest"), target: id }).strict(),
      z
        .object({
          type: z.literal("select"),
          slot: z.number().int().min(0).max(5),
        })
        .strict(),
      z
        .object({
          type: z.literal("moveItem"),
          from: slot,
          to: slot,
          quantity: quantity.optional(),
          uid: id.optional(),
        })
        .strict(),
      z
        .object({
          type: z.literal("quickMove"),
          from: slot,
          uid: id.optional(),
        })
        .strict(),
      z
        .object({
          type: z.literal("split"),
          from: slot,
          to: slot,
          quantity: quantity.optional(),
        })
        .strict(),
      z
        .object({ type: z.literal("returnCursor"), preferred: slot.optional() })
        .strict(),
      z.object({ type: z.literal("drop"), slot, quantity, uid: id }).strict(),
      z
        .object({
          type: z.literal("craft"),
          recipe: id,
          quantity: z.number().int().min(1).max(10),
        })
        .strict(),
      z
        .object({
          type: z.literal("cancelCraft"),
          job: z.number().int().min(1),
        })
        .strict(),
      z.object({ type: z.literal("use"), slot }).strict(),
      z
        .object({
          type: z.literal("build"),
          building: id,
          position: z.tuple([
            z.number().finite(),
            z.number().finite(),
            z.number().finite(),
          ]),
          yaw: z.number().finite().min(-10000).max(10000),
          snap: z
            .object({ parentId: id, parentSocket: id, childSocket: id })
            .strict()
            .optional(),
        })
        .strict(),
      z.object({ type: z.literal("toggle"), target: id }).strict(),
      z.object({ type: z.literal("demolish"), target: id }).strict(),
      z
        .object({
          type: z.literal("transfer"),
          target: id,
          from: z.enum(["player", "container"]),
          source: slot,
          to: z.enum(["player", "container"]),
          destination: slot,
          quantity: quantity.optional(),
          uid: id.optional(),
        })
        .strict(),
      z
        .object({
          type: z.literal("quickContainer"),
          target: id,
          from: z.enum(["player", "container"]),
          source: slot,
          uid: id.optional(),
        })
        .strict(),
      z
        .object({
          type: z.literal("stationCraft"),
          target: id,
          recipe: id,
          quantity: z.number().int().min(1).max(10),
        })
        .strict(),
      z
        .object({
          type: z.literal("stationSupply"),
          target: id,
          recipe: id,
          quantity: z.number().int().min(1).max(10),
        })
        .strict(),
      z
        .object({
          type: z.literal("stationCancel"),
          target: id,
          job: z.number().int().min(1),
        })
        .strict(),
      z.object({ type: z.literal("upgradeStation"), target: id }).strict(),
      z
        .object({
          type: z.literal("improve"),
          target: id,
          slot,
          operation: z.enum(["repair", "upgrade"]),
        })
        .strict(),
      z
        .object({
          type: z.literal("fire"),
          target: id,
          operation: z.enum(["fuel", "toggle", "take", "cook"]),
          item: id.optional(),
        })
        .strict(),
      z.object({ type: z.literal("respawn") }).strict(),
      z
        .object({
          type: z.literal("fish"),
          operation: z.enum(["start", "cast", "reel", "cancel"]),
          held: z.boolean().optional(),
        })
        .strict(),
      z.object({ type: z.literal("attack"), target: id.optional() }).strict(),
      z
        .object({ type: z.literal("carcass"), target: id, carcass: id })
        .strict(),
    ]),
  })
  .strict();
export type GameCommand = z.infer<typeof actionSchema>["command"];
export interface ActionResult {
  seq: number;
  ok: boolean;
  error?: string;
}
