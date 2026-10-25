import RAPIER from "@dimforge/rapier3d-compat";

export const Layers = {
  vehicle: 128,
  terrain: 1,
  obstacle: 2,
  player: 4,
  interactable: 8,
  building: 16,
  food: 32,
  animal: 64,
} as const;
export const groups = (membership: number, mask = 0xffff): number =>
  ((membership << 16) | mask) >>> 0;
export const SOLID_MASK =
  Layers.vehicle |
  Layers.terrain |
  Layers.obstacle |
  Layers.interactable |
  Layers.building |
  Layers.animal;
export const PLAYER_QUERY = groups(Layers.player, SOLID_MASK);
export const TERRAIN_QUERY = groups(Layers.player, Layers.terrain);
export const FIXED_DT = 1 / 60;
let initialization: Promise<void> | undefined;

/** Owns WASM resources and a bounded, fixed-step simulation clock. */
export class PhysicsWorld {
  readonly world: RAPIER.World;
  private accumulator = 0;
  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_DT;
  }
  static async create(): Promise<PhysicsWorld> {
    await (initialization ??= RAPIER.init());
    return new PhysicsWorld();
  }
  get alpha(): number {
    return this.accumulator / FIXED_DT;
  }
  advance(
    delta: number,
    before: (dt: number) => void,
    after: () => void = () => {},
  ): number {
    this.accumulator += Math.min(Math.max(delta, 0), FIXED_DT * 5);
    let steps = 0;
    while (this.accumulator + 1e-10 >= FIXED_DT && steps < 5) {
      before(FIXED_DT);
      this.world.step();
      after();
      this.accumulator = Math.max(0, this.accumulator - FIXED_DT);
      steps++;
    }
    return steps;
  }
  resetClock(): void {
    this.accumulator = 0;
  }
  ground(
    x: number,
    z: number,
    fromY: number,
  ): RAPIER.RayColliderIntersection | null {
    return this.world.castRayAndGetNormal(
      new RAPIER.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 }),
      20000,
      true,
      undefined,
      TERRAIN_QUERY,
    );
  }
  get colliderCount(): number {
    return this.world.colliders.len();
  }
  dispose(): void {
    this.world.free();
  }
}
