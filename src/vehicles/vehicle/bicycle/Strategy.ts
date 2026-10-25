import type {
  VehicleStrategy,
  VehicleStrategyPreparation,
} from "../../VehicleStrategyRegistry";

export const strategy: VehicleStrategy = (
  {
    record: p,
    definition: d,
    water: w,
    floor,
    slope,
    groundSupport,
    driverPresent,
  },
  i,
  dt,
) => {
  const deep = w.depth > 0.8 && p.position[1] < w.surfaceHeight + 0.6;
  const braking = driverPresent === false || i.jump || i.ascend === true;
  const speed = Math.hypot(p.velocity[0], p.velocity[2]);
  p.yaw -= i.x * d.steering * dt * Math.min(1, speed / 2);
  const target =
    deep || braking
      ? 0
      : (-i.z * d.speed * (i.sprint ? 1.35 : 1)) /
        (1 + Math.max(0, slope * Math.sign(-i.z)) * 1.5);
  const blend =
    1 - Math.exp(-(braking || deep ? 12 : i.z ? d.acceleration : d.drag) * dt);
  p.velocity[0] += (-Math.sin(p.yaw) * target - p.velocity[0]) * blend;
  p.velocity[2] += (-Math.cos(p.yaw) * target - p.velocity[2]) * blend;
  const support = groundSupport;
  const walkable = support && support.normalY >= Math.SQRT1_2;
  if (walkable) {
    const blend = 1 - Math.exp(-16 * dt);
    p.pitch = (p.pitch ?? 0) + (support.pitch - (p.pitch ?? 0)) * blend;
    p.roll = (p.roll ?? 0) + (support.roll - (p.roll ?? 0)) * blend;
  }
  const clearance =
    d.collider.half[1] / (walkable ? support.normalY : 1) + 0.05;
  // Travel along the ground tangent. A centre-only downward spring fights the
  // uphill sweep and repeatedly drains propulsion at the front of the hull.
  const climb = walkable
    ? support.riseX * p.velocity[0] + support.riseZ * p.velocity[2]
    : 0;
  p.velocity[1] = Math.max(
    -12,
    Math.min(8, climb + (floor + clearance - p.position[1]) * 10),
  );
};

export const prepareGround: VehicleStrategyPreparation = (
  context,
  ground,
  physics,
  generator,
  queries,
) => {
  const { record: p, definition: d } = context;
  const sin = Math.sin(p.yaw),
    cos = Math.cos(p.yaw),
    reach = d.collider.half[2] + 0.35;
  const height = (direction: number) => {
    const x = p.position[0] - sin * reach * direction,
      z = p.position[2] - cos * reach * direction;
    const from = p.position[1] + 3,
      hit = physics.ground(x, z, from);
    queries.queries++;
    return hit ? from - hit.timeOfImpact : generator.height(x, z);
  };
  const front = height(1),
    rear = height(-1);
  const slope = (front - rear) / (reach * 2);
  context.slope = slope;
  const lateral =
    ground && ground.normal.y > 0.1
      ? -(ground.normal.x * cos - ground.normal.z * sin) / ground.normal.y
      : 0;
  const riseX = lateral * cos - slope * sin,
    riseZ = -lateral * sin - slope * cos;
  const normalY = 1 / Math.hypot(riseX, 1, riseZ);
  context.groundSupport = {
    pitch: Math.atan(slope),
    roll: Math.atan(lateral / Math.hypot(1, slope)),
    riseX,
    riseZ,
    normalY,
  };
  if (normalY >= Math.SQRT1_2) context.floor = (front + rear) / 2;
};
