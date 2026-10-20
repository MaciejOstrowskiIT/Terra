import type { BiomeName } from "../world/types";
import { DefinitionRegistry } from "../mods/DefinitionRegistry";
export type Species = "deer" | "boar" | "wolf" | "rabbit";
export type AnimalState =
  | "Idle"
  | "Wander"
  | "Graze"
  | "Patrol"
  | "Alert"
  | "Flee"
  | "Chase"
  | "Attack"
  | "Return"
  | "Dead";
export interface AnimalDefinition {
  id: Species;
  name: string;
  temperament: "passive" | "defensive" | "predator";
  health: number;
  walk: number;
  run: number;
  detection: number;
  fov: number;
  perceptionInterval: number;
  memory: number;
  leash: number;
  maxChase: number;
  attackRange: number;
  damage: number;
  attackCooldown: number;
  windup: number;
  radius: number;
  height: number;
  maxSlope: number;
  density: number;
  biomes: BiomeName[];
  states: AnimalState[];
  respawn: number;
  carcassLifetime: number;
  loot: Record<string, number>;
}
const common = {
  perceptionInterval: 0.35,
  memory: 6,
  leash: 90,
  maxChase: 25,
  attackRange: 1.9,
  attackCooldown: 1.7,
  windup: 0.4,
  maxSlope: 0.65,
  respawn: 172800,
  carcassLifetime: 10800,
};
const species: AnimalDefinition[] = [
  {
    ...common,
    id: "deer",
    name: "Deer",
    temperament: "passive",
    health: 60,
    walk: 1.8,
    run: 7,
    detection: 18,
    fov: 300,
    damage: 0,
    radius: 0.4,
    height: 1.8,
    density: 3.5,
    biomes: ["Forest", "Grasslands"],
    states: ["Idle", "Wander", "Graze", "Alert", "Flee", "Dead"],
    loot: { "raw-meat": 4, "deer-hide": 2 },
  },
  {
    ...common,
    id: "boar",
    windup: 0.65,
    name: "Boar",
    temperament: "defensive",
    health: 100,
    walk: 1.5,
    run: 6,
    detection: 12,
    fov: 230,
    damage: 15,
    radius: 0.45,
    height: 1,
    density: 2.5,
    biomes: ["Forest"],
    states: ["Idle", "Wander", "Alert", "Chase", "Attack", "Flee", "Dead"],
    loot: { "raw-meat": 3, leather: 2 },
  },
  {
    ...common,
    id: "wolf",
    name: "Wolf",
    temperament: "predator",
    health: 80,
    walk: 2,
    run: 7.5,
    detection: 25,
    fov: 220,
    damage: 12,
    radius: 0.34,
    height: 1.2,
    density: 1.1,
    biomes: ["Forest", "Mountains", "Snowy mountains"],
    states: ["Idle", "Patrol", "Alert", "Chase", "Attack", "Return", "Dead"],
    loot: { "raw-meat": 2, "wolf-pelt": 1 },
  },
  {
    ...common,
    id: "rabbit",
    name: "Rabbit",
    temperament: "passive",
    health: 20,
    walk: 1.5,
    run: 5,
    detection: 12,
    fov: 320,
    damage: 0,
    radius: 0.18,
    height: 0.65,
    density: 4,
    biomes: ["Grasslands"],
    states: ["Idle", "Wander", "Flee", "Dead"],
    loot: { "small-raw-meat": 1, "rabbit-fur": 1 },
  },
];
export class AnimalRegistry extends DefinitionRegistry<AnimalDefinition> {
  constructor() {
    super(species);
  }
}
export const animalRegistry = new AnimalRegistry();
export const wildlifeConfig = {
  maxActive: 40,
  simulationRadius: 160,
  sleepRadius: 205,
  density: 1,
  aiInterval: 0.2,
  farAIInterval: 1,
  movementInterval: 0.05,
  pathInterval: 0.3,
  pathNodes: 140,
  pathRadius: 10,
  gridSize: 1.5,
};
