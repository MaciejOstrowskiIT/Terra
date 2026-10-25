import type { VehicleStrategy } from "../../VehicleStrategyRegistry";

export const strategy: VehicleStrategy = (
  { record: p, definition: d, water: w, floor },
  i,
  dt,
) => {
  const afloat = w.depth > d.collider.half[1] + 0.12;
  p.yaw -= i.x * d.steering * dt * (afloat ? 1 : 0.1);
  const thrust = afloat ? -i.z * d.acceleration : 0;
  const drag = Math.exp(-(afloat ? d.drag : 6) * dt);
  p.velocity[0] =
    p.velocity[0] * drag -
    Math.sin(p.yaw) * thrust * dt +
    (afloat ? w.flowVelocity.x * dt * 0.7 : 0);
  p.velocity[2] =
    p.velocity[2] * drag -
    Math.cos(p.yaw) * thrust * dt +
    (afloat ? w.flowVelocity.z * dt * 0.7 : 0);
  const level = afloat
    ? w.surfaceHeight - 0.05
    : floor + d.collider.half[1] + 0.04;
  p.velocity[1] = Math.max(-2, Math.min(2, (level - p.position[1]) * 5));
};
