import { definition as boatDefinition } from "./vehicle/wooden-boat/Definition";
import { definition as bicycleDefinition } from "./vehicle/bicycle/Definition";
import { definition as helicopterDefinition } from "./vehicle/helicopter/Definition";
import { DefinitionRegistry } from "../mods/DefinitionRegistry";
import type { Vec3 } from "../building/BuildingRegistry";

export interface VehicleDefinition {
  id: string;
  name: string;
  type: "LAND" | "WATER" | "AIR";
  strategy: string;
  model: string;
  speed: number;
  acceleration: number;
  steering: number;
  mass: number;
  drag: number;
  durability: number;
  energy: "none" | "fuel" | "stamina";
  collider: { half: Vec3 };
  seats: { role: "driver" | "passenger"; position: Vec3 }[];
}
export function validVehicle(d: VehicleDefinition): boolean {
  return (
    !!d &&
    typeof d.id === "string" &&
    typeof d.name === "string" &&
    ["LAND", "WATER", "AIR"].includes(d.type) &&
    typeof d.strategy === "string" &&
    typeof d.model === "string" &&
    d.model.length > 0 &&
    ["none", "fuel", "stamina"].includes(d.energy) &&
    [d.speed, d.acceleration, d.steering, d.mass, d.drag, d.durability].every(
      (n) => Number.isFinite(n) && n > 0 && n <= 10000,
    ) &&
    Array.isArray(d.collider?.half) &&
    d.collider.half.length === 3 &&
    d.collider.half.every((n) => Number.isFinite(n) && n > 0 && n <= 8) &&
    Array.isArray(d.seats) &&
    d.seats.length > 0 &&
    d.seats.length <= 8 &&
    d.seats[0]?.role === "driver" &&
    d.seats.every((s) => !!s && typeof s === "object") &&
    d.seats.filter((s) => s.role === "driver").length === 1 &&
    d.seats.every(
      (s) =>
        ["driver", "passenger"].includes(s.role) &&
        Array.isArray(s.position) &&
        s.position.length === 3 &&
        s.position.every((n) => Number.isFinite(n) && Math.abs(n) <= 8),
    )
  );
}
export class VehicleRegistry extends DefinitionRegistry<VehicleDefinition> {
  override replaceAll(definitions: readonly VehicleDefinition[]): void {
    for (const d of definitions)
      if (!validVehicle(d)) throw new Error("Invalid vehicle definition");
    super.replaceAll(definitions);
  }
  override register(d: VehicleDefinition): void {
    if (!validVehicle(d))
      throw new Error("Invalid vehicle definition: " + d.id);
    super.register(d);
  }
}
export const vehicleRegistry = new VehicleRegistry();
vehicleRegistry.register(boatDefinition);
vehicleRegistry.register(bicycleDefinition);
vehicleRegistry.register(helicopterDefinition);