import type { VehicleRecord } from "./VehicleStore";
import type { Vec3 } from "../building/BuildingRegistry";

/** Shared YXZ attitude convention, independent of Three.js and Rapier. */
export function vehicleRotation(
  p: Pick<VehicleRecord, "yaw" | "pitch" | "roll">,
) {
  const x = (p.pitch ?? 0) / 2,
    y = p.yaw / 2,
    z = (p.roll ?? 0) / 2;
  const sx = Math.sin(x),
    cx = Math.cos(x),
    sy = Math.sin(y),
    cy = Math.cos(y),
    sz = Math.sin(z),
    cz = Math.cos(z);
  return {
    x: sx * cy * cz + cx * sy * sz,
    y: cx * sy * cz - sx * cy * sz,
    z: cx * cy * sz - sx * sy * cz,
    w: cx * cy * cz + sx * sy * sz,
  };
}
export function vehicleSeatPosition(p: VehicleRecord, offset: Vec3) {
  const q = vehicleRotation(p),
    [x, y, z] = offset;
  const tx = 2 * (q.y * z - q.z * y),
    ty = 2 * (q.z * x - q.x * z),
    tz = 2 * (q.x * y - q.y * x);
  return {
    x: p.position[0] + x + q.w * tx + q.y * tz - q.z * ty,
    y: p.position[1] + y + q.w * ty + q.z * tx - q.x * tz,
    z: p.position[2] + z + q.w * tz + q.x * ty - q.y * tx,
  };
}
