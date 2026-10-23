import { schema, t } from "@colyseus/schema";
export class NetworkPlayer extends schema({
  name: t.string(),
  x: t.float64(),
  y: t.float64(),
  z: t.float64(),
  yaw: t.float32(),
  pitch: t.float32(),
  seq: t.uint32(),
  tick: t.uint32(),
  state: t.string(),
  health: t.float32(),
  stamina: t.float32(),
  equipment: t.string(),
  teleport: t.uint32(),
}) {}
export class NetworkAnimal extends schema({
  x: t.float64(),
  y: t.float64(),
  z: t.float64(),
  yaw: t.float32(),
  speed: t.float32(),
  state: t.string(),
  health: t.float32(),
  tick: t.uint32(),
}) {}
export class NetworkProjectile extends schema({
  x: t.float64(),
  y: t.float64(),
  z: t.float64(),
  vx: t.float32(),
  vy: t.float32(),
  vz: t.float32(),
}) {}
export class NetworkWorld extends schema({
  players: t.map(NetworkPlayer).view(),
  animals: t.map(NetworkAnimal).view(),
  projectiles: t.map(NetworkProjectile).view(),
  tick: t.uint32(),
  elapsed: t.float64(),
  weatherTime: t.float64(),
}) {}
