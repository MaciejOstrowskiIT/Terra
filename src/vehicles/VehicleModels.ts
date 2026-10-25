import { createModel as createBoatModel } from "./vehicle/wooden-boat/Model";
import { createModel as createBicycleModel } from "./vehicle/bicycle/Model";
import {
  createModel as createHelicopterModel,
  animation as helicopterAnimation,
} from "./vehicle/helicopter/Model";
import type * as THREE from "three/webgpu";
type Factory = () => THREE.BufferGeometry;
export interface VehicleModelPart {
  id: string;
  geometry: Factory;
  position: readonly [number, number, number];
  axis: "x" | "y" | "z";
  radiansPerSecond: number;
}
export interface VehicleModelAnimation {
  body: Factory;
  parts: readonly VehicleModelPart[];
}
const models = new Map<
  string,
  { factory: Factory; animation?: VehicleModelAnimation }
>();
const noParts: readonly VehicleModelPart[] = [];
export function registerVehicleModel(
  id: string,
  factory: Factory,
  animation?: VehicleModelAnimation,
): void {
  if (models.has(id)) throw new Error("Duplicate vehicle model: " + id);
  models.set(id, { factory, animation });
}
export function vehicleGeometry(
  id: string,
  animated = false,
): THREE.BufferGeometry {
  const model = models.get(id);
  if (!model) throw new Error("Unknown vehicle model: " + id);
  return (animated && model.animation ? model.animation.body : model.factory)();
}
export function vehicleModelParts(id: string): readonly VehicleModelPart[] {
  return models.get(id)?.animation?.parts ?? noParts;
}
registerVehicleModel("boat", createBoatModel);
registerVehicleModel("bicycle", createBicycleModel);
registerVehicleModel("helicopter", createHelicopterModel, helicopterAnimation);
