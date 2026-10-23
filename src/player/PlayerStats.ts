export const defaultStatsConfig = {
  maxHealth: 100,
  maxStamina: 100,
  sprintDrain: 18,
  jumpCost: 15,
  regeneration: 22,
  regenerationDelay: 0.8,
};
export class PlayerStats {
  health: number;
  stamina: number;
  hunger = 100;
  thirst = 100;
  bodyTemperature = 37;
  wetness = 0;
  oxygen = 100;
  maxOxygen = 100;
  movementMultiplier = 1;
  damageMultiplier = 1;
  armorBonus = 0;
  harvestingMultiplier = 1;
  craftingMultiplier = 1;
  staminaRecovery = 1;
  pendingJumpHunger = 0;
  private delay = 0;
  private exhausted = false;
  constructor(readonly config = { ...defaultStatsConfig }) {
    this.health = config.maxHealth;
    this.stamina = config.maxStamina;
  }
  get canSprint(): boolean {
    return !this.exhausted && this.stamina > 0;
  }
  spend(amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 0 || this.stamina + 1e-8 < amount)
      return false;
    this.stamina = Math.max(0, this.stamina - amount);
    this.delay = this.config.regenerationDelay;
    if (this.stamina === 0) this.exhausted = true;
    return true;
  }
  jump(): boolean {
    if (this.stamina < this.config.jumpCost) return false;
    this.pendingJumpHunger += 0.08;
    this.stamina -= this.config.jumpCost;
    this.delay = this.config.regenerationDelay;
    return true;
  }
  step(dt: number, sprinting: boolean): void {
    if (sprinting && this.canSprint) {
      this.stamina = Math.max(0, this.stamina - this.config.sprintDrain * dt);
      this.delay = this.config.regenerationDelay;
      if (this.stamina === 0) this.exhausted = true;
    } else {
      this.delay = Math.max(0, this.delay - dt);
      if (this.delay === 0)
        this.stamina = Math.min(
          this.config.maxStamina,
          this.stamina + this.config.regeneration * this.staminaRecovery * dt,
        );
      if (this.stamina >= this.config.maxStamina * 0.2) this.exhausted = false;
    }
  }
  reset(): void {
    this.oxygen = this.maxOxygen;
    this.health = this.config.maxHealth;
    this.stamina = this.config.maxStamina;
    this.hunger = 100;
    this.thirst = 100;
    this.bodyTemperature = 37;
    this.wetness = 0;
    this.pendingJumpHunger = 0;
    this.staminaRecovery = 1;
    this.delay = 0;
    this.exhausted = false;
  }
}
