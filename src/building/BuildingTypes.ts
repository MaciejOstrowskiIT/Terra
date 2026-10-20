import type { BuildingType, Vec3 } from "./BuildingRegistry";
import type { InventoryState } from "../inventory/InventoryService";
export interface SnapConnection {
  parentId: string;
  parentSocket: string;
  childSocket: string;
}
export interface BuildingPlacement {
  type: BuildingType;
  position: Vec3;
  yaw: number;
  grounded: boolean;
  supportIds: string[];
  snap?: SnapConnection;
}
export interface PlacedBuilding extends BuildingPlacement {
  id: string;
  health: number;
  doorOpen: boolean;
  lit: boolean;
  container?: InventoryState;
}
export interface BuildingState {
  nextId: number;
  pieces: PlacedBuilding[];
}
export interface PlacementResult {
  ok: boolean;
  error?: string;
}
export const emptyBuildings = (): BuildingState => ({ nextId: 1, pieces: [] });
export const cloneBuilding = (p: PlacedBuilding): PlacedBuilding =>
  structuredClone(p);
