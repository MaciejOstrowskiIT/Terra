import { buildingRegistry } from "./BuildingRegistry";
import type { PlacedBuilding } from "./BuildingTypes";
import { rotatePoint } from "./BuildingSnapping";
export function isWeatherCover(p: PlacedBuilding): boolean {
  const d = buildingRegistry.get(p.type);
  return (
    p.type === "roof" ||
    p.type === "floor" ||
    !!d?.opening ||
    !!(d?.hinge?.axis === "x" && !p.doorOpen)
  );
}
export function buildingCoversPoint(
  p: PlacedBuilding,
  x: number,
  z: number,
): boolean {
  const d = buildingRegistry.get(p.type);
  if (!d || !isWeatherCover(p)) return false;
  const local = rotatePoint([x - p.position[0], 0, z - p.position[2]], -p.yaw);
  if (d.hinge) {
    const c = d.collisions[0];
    return (
      Math.abs(local[0] - d.hinge.pivot[0] - c.center[0]) <= c.half[0] &&
      Math.abs(local[2] - d.hinge.pivot[2] - c.center[2]) <= c.half[2]
    );
  }
  if (Math.abs(local[0]) > 1.5 || Math.abs(local[2]) > 1.5) return false;
  return (
    !d.opening ||
    Math.abs(local[0] - d.opening.center[0]) >= d.opening.width / 2 ||
    Math.abs(local[2] - d.opening.center[1]) >= d.opening.depth / 2
  );
}
