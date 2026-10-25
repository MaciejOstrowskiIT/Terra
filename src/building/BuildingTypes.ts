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
  /** Terrain-derived support depth; absent in legacy saves means 0.9 m. */
  foundationDepth?: number;
}
export interface PlacedBuilding extends BuildingPlacement {
  id: string;
  health: number;
  doorOpen: boolean;
  lit: boolean;
  /** Free testing placements must never generate XP or demolition refunds. */
  testBuilt?: boolean;
  container?: InventoryState;
  /** World ammunition pickup; backing inventory reuses atomic loot persistence. */
  arrowPickup?: { itemId: "wooden-arrow" | "stone-arrow"; direction: Vec3 };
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
