import type { MovementInput } from "../player/PlayerController";
import type { WaterSample } from "../water/WaterVolumeSystem";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import type { VehicleDefinition } from "./VehicleRegistry";
import type { VehicleRecord } from "./VehicleStore";
import { strategy as boatStrategy } from "./vehicle/wooden-boat/Strategy";
import {
  strategy as bicycleStrategy,
  prepareGround,
} from "./vehicle/bicycle/Strategy";
import { strategy as helicopterStrategy } from "./vehicle/helicopter/Strategy";

export interface VehicleMotionContext {
  record: VehicleRecord;
  definition: VehicleDefinition;
  water: WaterSample;
  floor: number;
  slope: number;
  /** False for unattended vehicles; absent for legacy strategy callers. */
  driverPresent?: boolean;
  groundSupport?: {
    pitch: number;
    roll: number;
    riseX: number;
    riseZ: number;
    normalY: number;
  };
}
export interface VehicleInput extends MovementInput {
  throttle?: number;
  pitch?: number;
  roll?: number;
  yaw?: number;
}
export type VehicleStrategy = (
  context: VehicleMotionContext,
  input: VehicleInput,
  dt: number,
) => void;

/** Optional vehicle-specific probes; shared collision/movement stays in the controller. */
export type VehicleStrategyPreparation = (
  context: VehicleMotionContext,
  ground: ReturnType<PhysicsWorld["ground"]>,
  physics: PhysicsWorld,
  generator: TerrainGenerator,
  queries: { queries: number },
) => void;
interface StrategyEntry {
  step: VehicleStrategy;
  prepare?: VehicleStrategyPreparation;
}
const strategies = new Map<string, StrategyEntry>();
export function registerVehicleStrategy(
  id: string,
  strategy: VehicleStrategy,
  prepare?: VehicleStrategyPreparation,
): void {
  if (strategies.has(id)) throw new Error("Duplicate vehicle strategy: " + id);
  strategies.set(id, { step: strategy, prepare });
}
export function getVehicleStrategy(id: string): StrategyEntry | undefined {
  return strategies.get(id);
}
registerVehicleStrategy("paddles", boatStrategy);
registerVehicleStrategy("pedals", bicycleStrategy, prepareGround);

registerVehicleStrategy("helicopter-flight", helicopterStrategy);
