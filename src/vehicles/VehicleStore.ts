import type { PlacedBuilding } from "../building/BuildingTypes";
import { buildingRegistry, type Vec3 } from "../building/BuildingRegistry";
import { vehicleRegistry } from "./VehicleRegistry";

export interface VehicleRecord {
  id: string;
  definition: string;
  position: Vec3;
  yaw: number;
  pitch?: number;
  roll?: number;
  velocity: Vec3;
  health: number;
  owner: string;
}
export interface VehicleSave {
  version: 1;
  records: VehicleRecord[];
}
export interface VehicleSnapshot extends VehicleSave {
  seats: { player: string; vehicle: string; seat: number }[];
}
export interface VehiclePose {
  position: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
}
export class VehicleStore {
  readonly records = new Map<string, VehicleRecord>();
  /** Transient fixed-step history. Never persisted or sent as world mutations. */
  readonly previousPoses = new Map<string, VehiclePose>();
  revision = 0;
  seed = "";
  placementOwner = "single-player";
  onChange: () => void = () => {};
  capturePrevious(p: VehicleRecord): void {
    let pose = this.previousPoses.get(p.id);
    if (!pose) {
      pose = {
        position: [...p.position],
        yaw: p.yaw,
        pitch: p.pitch ?? 0,
        roll: p.roll ?? 0,
      };
      this.previousPoses.set(p.id, pose);
    }
    pose.position[0] = p.position[0];
    pose.position[1] = p.position[1];
    pose.position[2] = p.position[2];
    pose.yaw = p.yaw;
    pose.pitch = p.pitch ?? 0;
    pose.roll = p.roll ?? 0;
  }
  create(p: PlacedBuilding): void {
    const definition = buildingRegistry.get(p.type)?.vehicle;
    const d = definition && vehicleRegistry.get(definition);
    if (!d || this.records.has(p.id)) return;
    this.records.set(p.id, {
      id: p.id,
      definition: d.id,
      position: [
        p.position[0],
        p.position[1] + (d.type === "LAND" ? d.collider.half[1] : -0.05),
        p.position[2],
      ],
      yaw: p.yaw,
      velocity: [0, 0, 0],
      health: Math.min(d.durability, p.health),
      owner: this.placementOwner,
    });
    this.revision++;
    this.onChange();
  }
  snapshot(): VehicleSave {
    return {
      version: 1,
      records: [...this.records.values()].map((p) => structuredClone(p)),
    };
  }
  restore(raw: unknown, seed: string): void {
    this.records.clear();
    this.previousPoses.clear();
    this.seed = seed;
    this.revision++;
    const s = raw as Partial<VehicleSave> | undefined;
    if (s?.version !== 1 || !Array.isArray(s.records)) return;
    const vector = (v: unknown): v is Vec3 =>
      Array.isArray(v) &&
      v.length === 3 &&
      v.every(
        (n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e8,
      );
    for (const p of s.records.slice(0, 128)) {
      const d = p && vehicleRegistry.get(p.definition);
      if (
        !d ||
        typeof p.id !== "string" ||
        !p.id.startsWith(`b1:${encodeURIComponent(seed)}:`) ||
        this.records.has(p.id) ||
        !vector(p.position) ||
        !vector(p.velocity) ||
        !Number.isFinite(p.yaw) ||
        !Number.isFinite(p.health) ||
        p.health <= 0
      )
        continue;
      this.records.set(p.id, {
        id: p.id,
        definition: d.id,
        position: [...p.position],
        velocity: p.velocity.map((n) => Math.max(-30, Math.min(30, n))) as Vec3,
        yaw: p.yaw % (Math.PI * 2),
        pitch: Number.isFinite(p.pitch) ? p.pitch : 0,
        roll: Number.isFinite(p.roll) ? p.roll : 0,
        health: Math.min(d.durability, p.health),
        owner: typeof p.owner === "string" ? p.owner.slice(0, 128) : "",
      });
    }
  }
}
