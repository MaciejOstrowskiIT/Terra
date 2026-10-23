import type { InventoryState } from "../inventory/InventoryService";
import type { CraftingState } from "../crafting/CraftingService";
import type { SurvivalState } from "../survival/SurvivalService";
import type { TechnologyState } from "../crafting/StationService";
import type { BuildingState } from "../building/BuildingTypes";
import type { ResourceMutation } from "../persistence/WorldMutationStore";
import type { AnimalRecord } from "../wildlife/WildlifeService";
import type { AnimalState } from "../wildlife/AnimalRegistry";
import type { DamageResult } from "../combat/CombatTypes";
import type { MaterialKind } from "../resources/ResourceIdentity";
import type { Vec3 } from "../building/BuildingRegistry";
/** Transient presentation events, emitted only after authoritative persistence. */
export type WorldFeedback =
  | {
      kind: "resource";
      attacker: string;
      mutation: ResourceMutation;
      point: Vec3;
      direction: Vec3;
      reward: number;
      material: MaterialKind;
      damage: number;
    }
  | { kind: "combat"; result: DamageResult; health: number }
  | { kind: "miss"; attacker: string; point: Vec3; blocked: boolean };
export interface PlayerGameplay {
  testTools?: { authorized: boolean; freeBuild: boolean };
  progression?: import("../progression/ProgressionService").ProgressionState;
  progressionTelemetry?: import("../progression/ProgressionService").ProgressionTelemetry;
  inventory: InventoryState;
  crafting: CraftingState;
  survival: SurvivalState;
  selectedSlot: number;
  actionSeq: number;
  nextAttack?: number;
  receipts?: {
    seq: number;
    fingerprint: string;
    result: import("./Protocol").ActionResult;
  }[];
  water: { castSequence: number; catches: number };
  environment?: {
    temperature: number;
    sheltered: boolean;
    heat: number;
    useRemaining: number;
  };
}
export interface NearbyWorld {
  buildings: BuildingState;
  mutations: ResourceMutation[];
  technology: TechnologyState;
  animals: {
    record: AnimalRecord;
    state: AnimalState;
    yaw: number;
    speed: number;
  }[];
  fishing: {
    phase: string;
    tension: number;
    progress: number;
    message: string;
    charge: number;
    point: [number, number, number] | null;
  };
  elapsed: number;
  weatherTime: number;
}
