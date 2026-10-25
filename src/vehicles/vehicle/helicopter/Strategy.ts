import type { VehicleStrategy } from "../../VehicleStrategyRegistry";

/** Arcade flight: W/S forward/reverse, A/D yaw, jump/ascend climb, crouch descend. */
export const strategy: VehicleStrategy = (
  { record: p, definition: d, floor, water },
  i,
  dt,
) => {
  const smoothing = (rate: number) => 1 - Math.exp(-rate * dt);
  // yaw is the absolute camera heading, not a turn-axis input.
  const turn = i.x;
  p.yaw -= turn * d.steering * dt;

  const forward = -i.z;
  const targetSpeed = forward * d.speed * (i.sprint ? 1.3 : 1);
  const moveBlend = smoothing(forward ? d.acceleration : d.drag);
  p.velocity[0] += (-Math.sin(p.yaw) * targetSpeed - p.velocity[0]) * moveBlend;
  p.velocity[2] += (-Math.cos(p.yaw) * targetSpeed - p.velocity[2]) * moveBlend;

  // The aircraft is kept above terrain / water while grounded; no separate fuel state.
  const surface = Math.max(
    floor,
    water.depth > 0 ? water.surfaceHeight : floor,
  );
  const restingY = surface + d.collider.half[1] + 0.12;
  const climb = i.ascend === true || i.jump;
  const descend = i.crouch;
  const verticalInput = Number(climb) - Number(descend);
  const verticalTarget = verticalInput > 0 ? 5.5 : verticalInput < 0 ? -3.5 : 0;
  p.velocity[1] +=
    (verticalTarget - p.velocity[1]) * smoothing(verticalInput ? 3.2 : 4.5);

  // Prevent the simple kinematic controller from sinking below the surface.
  if (p.position[1] <= restingY && p.velocity[1] < 0) {
    p.velocity[1] = Math.max(0, (restingY - p.position[1]) * 8);
  }

  // Small visual attitude effects using the existing persisted pitch / roll.
  const targetPitch = -Math.max(-1, Math.min(1, forward)) * 0.1;
  const targetRoll = Math.max(-1, Math.min(1, turn)) * 0.1;
  p.pitch = (p.pitch ?? 0) + (targetPitch - (p.pitch ?? 0)) * smoothing(3.5);
  p.roll = (p.roll ?? 0) + (targetRoll - (p.roll ?? 0)) * smoothing(3.5);
};
