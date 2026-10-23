import RAPIER from "@dimforge/rapier3d-compat";
import { animalSpawns } from "../src/wildlife/AnimalSpawning";
import {
  AnimalAIController,
  type AITarget,
} from "../src/wildlife/AnimalAIController";
import {
  AnimalNavigation,
  emptyNavigation,
  type NavigationState,
} from "../src/wildlife/AnimalNavigation";
import { animalRegistry } from "../src/wildlife/AnimalRegistry";
import { ArmorSystem } from "../src/combat/ArmorSystem";
import { groups, Layers } from "../src/physics/PhysicsWorld";
import type { AuthorityDomain } from "./AuthorityDomain";
import type { AnimalRecord } from "../src/wildlife/WildlifeService";
import type { NearbyWorld } from "../src/network/GameplayState";
interface ActiveAnimal {
  readonly id: string;
  readonly position: import("../src/building/BuildingRegistry").Vec3;
  record: AnimalRecord;
  ai: AnimalAIController;
  navigation: NavigationState;
  collider: RAPIER.Collider | null;
  pendingDt: number;
}
export class ServerWildlife {
  readonly active = new Map<string, ActiveAnimal>();
  readonly owners = new Map<number, string>();
  readonly navigation: AnimalNavigation;
  aiMs = 0;
  private scanned = new Map<string, number>();
  constructor(private domain: AuthorityDomain) {
    const sim = domain.sim;
    this.navigation = new AnimalNavigation(
      sim.physics,
      () => sim.generator,
      sim.terrain.collision,
    );
  }
  private target(id: string): AITarget | null {
    const p = this.domain.sim.players.get(id),
      stats = this.domain.players.get(id);
    return p && stats
      ? {
          id,
          position: this.domain.position(p),
          alive: !stats.survival.dead,
          noise: p.controller.sprinting ? 1 : 0.5,
        }
      : null;
  }
  line(from: [number, number, number], to: [number, number, number]): boolean {
    const vector = {
        x: to[0] - from[0],
        y: to[1] - from[1],
        z: to[2] - from[2],
      },
      distance = Math.hypot(vector.x, vector.y, vector.z);
    if (distance < 0.01) return true;
    return !this.domain.sim.physics.world.castRay(
      new RAPIER.Ray(
        { x: from[0], y: from[1], z: from[2] },
        {
          x: vector.x / distance,
          y: vector.y / distance,
          z: vector.z / distance,
        },
      ),
      distance - 0.1,
      true,
      undefined,
      groups(Layers.player, Layers.terrain | Layers.building | Layers.obstacle),
    );
  }
  refresh(): void {
    const sim = this.domain.sim;
    for (const key of sim.terrain.chunks.keys()) {
      if (sim.elapsed - (this.scanned.get(key) ?? -Infinity) < 10) continue;
      this.scanned.set(key, sim.elapsed);
      const [x, z] = key.split(",").map(Number);
      for (const spawn of animalSpawns(sim.generator, x, z, 1)) {
        if (this.active.has(spawn.id)) continue;
        if (this.active.size >= 160) break;
        const record = this.domain.wildlife.ensure(
          spawn.id,
          spawn.species,
          spawn.position,
        );
        if (!this.domain.wildlife.available(record)) continue;
        const ai = new AnimalAIController(
          record,
          animalRegistry.get(record.species)!,
        );
        this.active.set(record.id, {
          id: record.id,
          get position() {
            return record.position;
          },
          record,
          ai,
          navigation: emptyNavigation(),
          collider: null,
          pendingDt: 0,
        });
      }
    }
    for (const key of this.scanned.keys())
      if (!sim.terrain.chunks.has(key)) this.scanned.delete(key);
    for (const [id, a] of this.active) {
      const near = [...sim.players.values()].some(
        (p) =>
          p.controller.position.distanceTo({
            x: a.record.position[0],
            y: a.record.position[1],
            z: a.record.position[2],
          }) < 240,
      );
      if (!near || !this.domain.wildlife.available(a.record)) {
        if (a.collider) {
          this.owners.delete(a.collider.handle);
          sim.physics.world.removeCollider(a.collider, false);
        }
        this.active.delete(id);
      }
    }
  }
  step(frameDt: number): void {
    const start = performance.now(),
      d = this.domain,
      sim = d.sim;
    for (const a of this.active.values()) {
      a.pendingDt += frameDt;
      const urgent =
        a.record.dead ||
        a.ai.state === "Chase" ||
        a.ai.state === "Attack" ||
        [...sim.players.values()].some(
          (p) =>
            Math.hypot(
              p.controller.position.x - a.record.position[0],
              p.controller.position.z - a.record.position[2],
            ) <= sim.config.INTERACTION_RADIUS,
        );
      if (!urgent && a.pendingDt < 0.2) continue;
      const dt = a.pendingDt;
      a.pendingDt = 0;
      const r = a.record,
        definition = a.ai.definition;
      if (r.dead) {
        if (a.collider) {
          this.owners.delete(a.collider.handle);
          sim.physics.world.removeCollider(a.collider, false);
          a.collider = null;
        }
        a.ai.tick(dt, {
          now: sim.elapsed,
          getTarget: () => null,
          findThreat: () => null,
          visible: () => false,
          attack: () => {},
        });
        continue;
      }
      a.ai.tick(dt, {
        now: sim.elapsed,
        getTarget: (id) => this.target(id),
        findThreat: () => {
          let best: AITarget | null = null,
            distance = Infinity;
          for (const id of sim.players.keys()) {
            const t = this.target(id);
            if (!t?.alive) continue;
            const dd = Math.hypot(
              t.position[0] - r.position[0],
              t.position[2] - r.position[2],
            );
            if (dd < definition.detection && dd < distance) {
              best = t;
              distance = dd;
            }
          }
          return best;
        },
        visible: (t) =>
          this.line(
            [
              r.position[0],
              r.position[1] + definition.height * 0.8,
              r.position[2],
            ],
            [t.position[0], t.position[1] + 1, t.position[2]],
          ),
        attack: (t) => {
          const actor = sim.players.get(t.id),
            p = d.players.get(t.id);
          if (!actor || !p) return;
          if (
            Math.hypot(
              t.position[0] - r.position[0],
              t.position[2] - r.position[2],
            ) >
            definition.attackRange + 0.3
          )
            return;
          if (
            !this.line(
              [
                r.position[0],
                r.position[1] + definition.height * 0.7,
                r.position[2],
              ],
              [t.position[0], t.position[1] + 1, t.position[2]],
            )
          )
            return;
          const armor = new ArmorSystem(p),
            damage =
              definition.damage * (1 - armor.mitigation("torso", "piercing"));
          armor.wear("torso", damage);
          if (p.survival.takeDamage(damage, definition.name, d.position(actor)))
            p.progression.award(
              "defense",
              Math.max(1, Math.min(20, Math.floor(damage / 2))),
              `${r.id}:${d.sim.tick}`,
              d.sim.elapsed,
            );
        },
        weather: () => {
          const w = d.weather.sample(r.position[0], r.position[2]),
            severe =
              w.condition === "Blizzard" || w.condition === "Thunderstorm";
          const cover = d.buildings
            .nearby(r.position[0], r.position[2], 40)
            .find((b) => b.type === "roof");
          return {
            activity: severe ? 0.25 : w.precipitation > 0.5 ? 0.6 : 1,
            seekCover:
              severe || (r.species === "rabbit" && w.precipitation > 0.2),
            cover: cover?.position ?? r.origin,
          };
        },
      });
      if (a.ai.destination && a.ai.speed > 0) {
        const v = this.navigation.direction(
          r.position,
          a.ai.destination,
          definition,
          a.navigation,
          dt,
          sim.elapsed,
          d.buildings.revision,
        );
        const x = r.position[0] + v[0] * a.ai.speed * dt,
          z = r.position[2] + v[1] * a.ai.speed * dt;
        const hit = sim.physics.ground(x, z, r.position[1] + 5);
        if (hit) {
          r.position = [x, r.position[1] + 5 - hit.timeOfImpact + 0.04, z];
          a.ai.yaw = Math.atan2(v[0], v[1]);
        }
      }
      if (!a.collider) {
        a.collider = sim.physics.world.createCollider(
          RAPIER.ColliderDesc.capsule(
            Math.max(0.05, definition.height / 2 - definition.radius),
            definition.radius,
          ).setCollisionGroups(groups(Layers.animal)),
        );
        this.owners.set(a.collider.handle, r.id);
      }
      a.collider.setTranslation({
        x: r.position[0],
        y: r.position[1] + definition.height / 2,
        z: r.position[2],
      });
    }
    this.aiMs = performance.now() - start;
  }
  nearby(x: number, z: number): NearbyWorld["animals"] {
    return [...this.active.values()]
      .filter(
        (a) =>
          Math.hypot(a.record.position[0] - x, a.record.position[2] - z) < 240,
      )
      .map((a) => ({
        record: structuredClone(a.record),
        state: a.ai.state,
        yaw: a.ai.yaw,
        speed: a.ai.speed,
      }));
  }
  dispose(): void {
    for (const a of this.active.values())
      if (a.collider)
        this.domain.sim.physics.world.removeCollider(a.collider, false);
    this.active.clear();
    this.owners.clear();
  }
}
