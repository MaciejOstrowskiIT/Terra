import {
  buildingRegistry,
  type BuildingDefinition,
  type Vec3,
} from "./BuildingRegistry";
import type { BuildingPlacement, PlacedBuilding } from "./BuildingTypes";
export const snapNumber = (n: number) => Math.round(n * 1e6) / 1e6;
export const normalizeYaw = (n: number) =>
  snapNumber(((n % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
export function rotatePoint(p: Vec3, yaw: number): Vec3 {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
}
export function worldPoint(p: Vec3, origin: Vec3, yaw: number): Vec3 {
  const q = rotatePoint(p, yaw);
  return q.map((v, i) => snapNumber(v + origin[i])) as Vec3;
}
export function socketWorld(
  parent: PlacedBuilding,
  socketId: string,
): {
  position: Vec3;
  yaw: number;
} | null {
  const s = buildingRegistry
    .get(parent.type)
    ?.sockets.find((s) => s.id === socketId);
  return s
    ? {
        position: worldPoint(s.position, parent.position, parent.yaw),
        yaw: normalizeYaw(parent.yaw + s.yaw),
      }
    : null;
}
/** Align explicit authored anchors; never round arbitrary world positions to a grid. */
export function snapPlacement(
  def: BuildingDefinition,
  parent: PlacedBuilding,
  socketId: string,
  rotation = 0,
): BuildingPlacement | null {
  const socket = buildingRegistry
      .get(parent.type)
      ?.sockets.find((s) => s.id === socketId),
    target = socketWorld(parent, socketId);
  if (!socket || !target) return null;
  const connectors = def.connectors.filter((c) => c.target === socket.type);
  if (!connectors.length) return null;
  const index =
      ((rotation % connectors.length) + connectors.length) % connectors.length,
    connector = connectors[index];
  const step =
    connector.rotationStep ??
    (connectors.length === 1 && def.id !== "door" ? Math.PI : 0);
  const flip = Math.floor(rotation / connectors.length) * step;
  const yaw = normalizeYaw(
      target.yaw - connector.yaw + (connector.opposite ? Math.PI : 0) + flip,
    ),
    offset = rotatePoint(connector.position, yaw);
  return {
    type: def.id,
    position: target.position.map((v, i) => snapNumber(v - offset[i])) as Vec3,
    yaw,
    grounded: false,
    supportIds: [parent.id],
    snap: {
      parentId: parent.id,
      parentSocket: socketId,
      childSocket: connector.id,
    },
  };
}
export function snapMatches(
  placement: BuildingPlacement,
  parent: PlacedBuilding,
): boolean {
  if (!placement.snap) return false;
  const def = buildingRegistry.get(placement.type)!,
    connection = placement.snap,
    target = socketWorld(parent, connection.parentSocket),
    connector = def.connectors.find((c) => c.id === connection.childSocket),
    socket = buildingRegistry
      .get(parent.type)
      ?.sockets.find((s) => s.id === connection.parentSocket);
  if (!target || !connector || connector.target !== socket?.type) return false;
  const point = worldPoint(
    connector.position,
    placement.position,
    placement.yaw,
  );
  if (point.some((v, i) => Math.abs(v - target.position[i]) > 0.0001))
    return false;
  const angle = normalizeYaw(
    placement.yaw +
      connector.yaw -
      target.yaw -
      (connector.opposite ? Math.PI : 0),
  );
  if (connector.rotationStep) {
    const turns = angle / connector.rotationStep;
    return Math.abs(turns - Math.round(turns)) < 0.0001;
  }
  return Math.abs(Math.sin(angle)) < 0.0001;
}
