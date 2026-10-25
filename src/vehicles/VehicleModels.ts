import { createModel as createBoatModel } from "./vehicle/wooden-boat/Model";
import { createModel as createBicycleModel } from "./vehicle/bicycle/Model";
import type * as THREE from "three/webgpu";
type Factory = () => THREE.BufferGeometry;
const models = new Map<string, Factory>();
export function registerVehicleModel(id: string, factory: Factory): void {
  if (models.has(id)) throw new Error("Duplicate vehicle model: " + id);
  models.set(id, factory);
}
export function vehicleGeometry(id: string): THREE.BufferGeometry {
  const factory = models.get(id);
  if (!factory) throw new Error("Unknown vehicle model: " + id);
  return factory();
}
registerVehicleModel("boat", createBoatModel);
registerVehicleModel("bicycle", createBicycleModel);
