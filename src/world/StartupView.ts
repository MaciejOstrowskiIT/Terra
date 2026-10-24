/** Conservative horizontal first-view footprint, independent of rendering/authority. */
export class StartupView {
  x = 0;
  z = 0;
  forwardX = 0;
  forwardZ = -1;
  halfAngle = Math.PI / 3;
  constructor(
    public size: number,
    public reach: number,
    public collisionRadius = 1,
  ) {}
  contains(cx: number, cz: number, span = 1): boolean {
    const px = Math.floor(this.x / this.size),
      pz = Math.floor(this.z / this.size);
    // Always finish the complete collision neighborhood, including behind the player.
    if (
      cx <= px + this.collisionRadius &&
      cx + span - 1 >= px - this.collisionRadius &&
      cz <= pz + this.collisionRadius &&
      cz + span - 1 >= pz - this.collisionRadius
    )
      return true;
    const dx = (cx + span / 2) * this.size - this.x,
      dz = (cz + span / 2) * this.size - this.z;
    const margin = span * this.size * Math.SQRT1_2;
    if (Math.hypot(dx, dz) > this.reach + margin) return false;
    const forward = dx * this.forwardX + dz * this.forwardZ;
    const side = Math.abs(dx * this.forwardZ - dz * this.forwardX);
    return (
      forward >= -margin &&
      side <= Math.max(0, forward) * Math.tan(this.halfAngle) + margin
    );
  }
  priority(cx: number, cz: number, near: boolean): number {
    const px = Math.floor(this.x / this.size),
      pz = Math.floor(this.z / this.size);
    const physical =
      Math.abs(cx - px) <= this.collisionRadius &&
      Math.abs(cz - pz) <= this.collisionRadius;
    return (
      (physical && near
        ? -300000
        : this.contains(cx, cz)
          ? -200000
          : near
            ? 0
            : 100000) +
      (cx - px) ** 2 +
      (cz - pz) ** 2
    );
  }
}
