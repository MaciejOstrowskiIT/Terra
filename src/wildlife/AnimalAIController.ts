import { seededRandom } from "../utils/SeededRandom";
import type { AnimalDefinition, AnimalState } from "./AnimalRegistry";
import type { AnimalRecord } from "./WildlifeService";
import type { Vec3 } from "../building/BuildingRegistry";
export interface AITarget {
  id: string;
  position: Vec3;
  alive: boolean;
  noise: number;
}
export interface AIContext {
  weather?: () => { activity: number; seekCover: boolean; cover: Vec3 | null };
  now: number;
  getTarget: (id: string) => AITarget | null;
  findThreat: () => AITarget | null;
  visible: (target: AITarget) => boolean;
  attack: (target: AITarget) => void;
}
export class AnimalStateMachine {
  state: AnimalState = "Idle";
  elapsed = 0;
  constructor(private allowed: AnimalState[]) {}
  transition(next: AnimalState): boolean {
    if (next === this.state || !this.allowed.includes(next)) return false;
    this.state = next;
    this.elapsed = 0;
    return true;
  }
  step(dt: number): void {
    this.elapsed += dt;
  }
}
/** No meshes, DOM, pathfinding or save writes: behavior only issues goals and one-shot attack intents. */
export class AnimalAIController {
  readonly machine: AnimalStateMachine;
  target: string | null = null;
  destination: Vec3 | null = null;
  lastKnown: Vec3 | null = null;
  yaw = 0;
  speed = 0;
  attackPoint: Vec3 | null = null;
  stuck = 0;
  hurt = 0;
  private random: () => number;
  private memory = 0;
  private pursuit = 0;
  private cooldown = 0;
  private ignoreUntil = 0;
  private stateDuration = 3;
  private landed = false;
  constructor(
    readonly record: AnimalRecord,
    readonly definition: AnimalDefinition,
  ) {
    this.machine = new AnimalStateMachine(definition.states);
    this.random = seededRandom(record.id + ":" + record.generation);
    this.yaw = this.random() * Math.PI * 2;
    if (record.dead) this.machine.transition("Dead");
  }
  get state(): AnimalState {
    return this.machine.state;
  }
  notice(target: AITarget, provoked = false): void {
    if (this.record.dead || (!provoked && this.state === "Return")) return;
    this.target = target.id;
    this.lastKnown = [...target.position];
    this.memory = 0;
    if (provoked) this.ignoreUntil = 0;
    if (this.definition.temperament === "passive") {
      if (this.state !== "Flee")
        this.machine.transition(
          this.definition.states.includes("Alert") ? "Alert" : "Flee",
        );
    } else if (this.state !== "Chase" && this.state !== "Attack")
      this.machine.transition("Alert");
  }
  giveUp(now: number): void {
    this.target = null;
    this.lastKnown = null;
    this.pursuit = 0;
    this.memory = 0;
    this.stuck = 0;
    this.ignoreUntil = now + 6;
    this.destination = [...this.record.origin];
    this.machine.transition(
      this.definition.states.includes("Return") ? "Return" : "Wander",
    );
    this.stateDuration = 20;
  }
  tick(dt: number, c: AIContext): void {
    const d = this.definition,
      m = this.machine,
      p = this.record.position;
    m.step(dt);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.hurt = Math.max(0, this.hurt - dt);
    if (this.record.dead) {
      m.transition("Dead");
      this.speed = 0;
      this.destination = null;
      return;
    }
    if (this.state === "Return") {
      this.destination = [...this.record.origin];
      this.speed = d.walk;
      if (
        Math.hypot(p[0] - this.destination[0], p[2] - this.destination[2]) <
          2 ||
        m.elapsed > 20 ||
        this.stuck > 5
      ) {
        m.transition("Idle");
        this.destination = null;
        this.ignoreUntil = c.now + 4;
        this.stuck = 0;
      }
      return;
    }
    let target = this.target ? c.getTarget(this.target) : null;
    if (target && !target.alive) {
      this.giveUp(c.now);
      target = null;
    }
    if (c.now >= this.ignoreUntil) {
      if (target && c.visible(target)) {
        this.lastKnown = [...target.position];
        this.memory = 0;
      } else if (target) this.memory += dt;
      if (!target) {
        const found = c.findThreat();
        if (found) {
          this.notice(found);
          target = found;
        }
      }
    }
    if (target) {
      this.pursuit += dt;
      const homeDistance = Math.hypot(
        p[0] - this.record.origin[0],
        p[2] - this.record.origin[2],
      );
      if (
        this.memory > d.memory ||
        this.pursuit > d.maxChase ||
        homeDistance > d.leash ||
        this.stuck > 4
      ) {
        this.giveUp(c.now);
        return;
      }
      const remembered = this.lastKnown ?? target.position,
        distance = Math.hypot(p[0] - remembered[0], p[2] - remembered[2]);
      if (this.state === "Alert") {
        this.yaw = Math.atan2(remembered[0] - p[0], remembered[2] - p[2]);
        this.speed = 0;
        this.destination = null;
        if (m.elapsed > 0.65)
          m.transition(d.temperament === "passive" ? "Flee" : "Chase");
        return;
      }
      if (
        d.temperament === "passive" ||
        this.state === "Flee" ||
        (d.id === "boar" && this.record.health < d.health * 0.2)
      ) {
        m.transition("Flee");
        let dx = p[0] - remembered[0],
          dz = p[2] - remembered[2],
          length = Math.hypot(dx, dz);
        if (length < 0.01) {
          dx = 1;
          dz = 0;
          length = 1;
        }
        this.destination = [
          p[0] + (dx / length) * 12,
          p[1],
          p[2] + (dz / length) * 12,
        ];
        this.speed = d.run;
        if (distance > d.detection * 1.6 || m.elapsed > 12) this.giveUp(c.now);
        return;
      }
      if (this.state === "Attack") {
        const locked = this.attackPoint ?? remembered;
        if (d.id === "boar") {
          if (m.elapsed < d.windup) {
            this.speed = 0;
            this.destination = null;
          } else if (m.elapsed < d.windup + 0.95) {
            this.destination = [...locked];
            this.speed = d.run;
            if (
              !this.landed &&
              Math.hypot(
                p[0] - target.position[0],
                p[2] - target.position[2],
              ) <= d.attackRange
            ) {
              this.landed = true;
              this.cooldown = d.attackCooldown;
              c.attack({ ...target, position: locked });
            }
          } else {
            this.cooldown = Math.max(this.cooldown, d.attackCooldown);
            m.transition("Chase");
            this.speed = 0;
            this.destination = null;
          }
        } else {
          this.speed = 0;
          this.destination = null;
          if (!this.landed && m.elapsed >= d.windup) {
            this.landed = true;
            this.cooldown = d.attackCooldown;
            if (distance <= d.attackRange + 0.2)
              c.attack({ ...target, position: locked });
          }
          if (m.elapsed > d.windup + 0.35) m.transition("Chase");
        }
        return;
      }
      if (
        distance <= (d.id === "boar" ? 6 : d.attackRange) &&
        this.memory === 0 &&
        this.cooldown === 0
      ) {
        this.attackPoint = [...remembered];
        this.yaw = Math.atan2(remembered[0] - p[0], remembered[2] - p[2]);
        this.landed = false;
        m.transition("Attack");
        this.destination = null;
        this.speed = 0;
        return;
      }
      m.transition("Chase");
      this.destination = [...remembered];
      this.speed = distance < d.attackRange ? 0 : d.run;
      return;
    }
    const weather = c.weather?.();
    if (weather?.seekCover && weather.cover) {
      const distance = Math.hypot(
        p[0] - weather.cover[0],
        p[2] - weather.cover[2],
      );
      this.destination = distance > 1.5 ? weather.cover : null;
      this.speed = distance > 1.5 ? d.walk * weather.activity : 0;
      m.transition(
        distance > 1.5
          ? d.states.includes("Patrol")
            ? "Patrol"
            : "Wander"
          : "Idle",
      );
      return;
    }
    if (
      weather &&
      weather.activity < 1 &&
      this.state === "Idle" &&
      m.elapsed < this.stateDuration / weather.activity
    ) {
      this.speed = 0;
      this.destination = null;
      return;
    }
    if (this.state === "Wander" || this.state === "Patrol") {
      this.speed = d.walk * (weather?.activity ?? 1);
      const arrived =
        this.destination &&
        Math.hypot(p[0] - this.destination[0], p[2] - this.destination[2]) < 1;
      if (arrived || m.elapsed > this.stateDuration || this.stuck > 3) {
        m.transition(
          d.states.includes("Graze") && this.random() < 0.5 ? "Graze" : "Idle",
        );
        this.destination = null;
        this.stateDuration = 2 + this.random() * 5;
        this.stuck = 0;
      }
    } else {
      this.speed = 0;
      this.destination = null;
      if (m.elapsed > this.stateDuration) {
        const angle = this.random() * Math.PI * 2,
          radius = 6 + this.random() * 15;
        this.destination = [
          this.record.origin[0] + Math.sin(angle) * radius,
          p[1],
          this.record.origin[2] + Math.cos(angle) * radius,
        ];
        this.stateDuration = 6 + this.random() * 9;
        m.transition(d.states.includes("Patrol") ? "Patrol" : "Wander");
      }
    }
  }
}
