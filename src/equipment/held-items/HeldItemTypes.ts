import type * as THREE from "three/webgpu";

/** Identyfikatory pozostają zgodne z equipment.definition.equipment.model. */
export const HELD_ITEM_IDS = [
  "axe", "pickaxe", "club", "spear", "sword", "bow", "torch", "rod",
] as const;

export type HeldItemId = (typeof HELD_ITEM_IDS)[number];

/** Dane dla animacji specyficznych dla danego modelu. */
export interface HeldItemFrame {
  dt: number;
  elapsed: number;
  draw: number;
  drawing: boolean;
  fishingCharge: number;
  fishingReel: boolean;
}

export interface HeldItemModel {
  readonly group: THREE.Group;
  /** Opcjonalny punkt zaczepienia żyłki — tylko w modelu wędki. */
  readonly tip?: THREE.Object3D;
  update?(frame: HeldItemFrame): void;
}
