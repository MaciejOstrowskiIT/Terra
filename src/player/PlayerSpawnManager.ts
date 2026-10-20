import { ContinentalGenerator } from "../world/ContinentalGenerator";
import { Vector3 } from "three/webgpu";
import RAPIER from "@dimforge/rapier3d-compat";
import type { TerrainGenerator } from "../world/TerrainGenerator";
import { generateVegetation } from "../world/VegetationGenerator";
import type { Detail } from "../world/types";
import { PhysicsWorld, PLAYER_QUERY } from "../physics/PhysicsWorld";
import type { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
import type { PlayerController } from "./PlayerController";

/** Deterministic dry, gentle, clear candidates; final placement uses the collider. */
function legacySpawnCandidates(
  terrain: TerrainGenerator,
  limit = 20,
): Vector3[] {
  const candidates: Vector3[] = [],
    cache = new Map<string, Detail[]>(),
    size = terrain.config.chunkSize;
  for (
    let radius = 0;
    radius <= 1024 && candidates.length < limit;
    radius += 16
  ) {
    for (
      let dz = -radius;
      dz <= radius && candidates.length < limit;
      dz += 16
    ) {
      for (
        let dx = -radius;
        dx <= radius && candidates.length < limit;
        dx += 16
      ) {
        if (radius && Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
        const x = dx + 7,
          z = dz + 7,
          s = terrain.surface(x, z);
        if (s.height < terrain.waterLevel(x, z) + 4 || s.slope > 0.42) continue;
        let valid = true;
        for (const [ox, oz] of [
          [2, 0],
          [-2, 0],
          [0, 2],
          [0, -2],
        ]) {
          if (Math.abs(terrain.height(x + ox, z + oz) - s.height) > 0.8)
            valid = false;
        }
        if (!valid) continue;
        for (
          let cz = Math.floor((z - 6) / size);
          cz <= Math.floor((z + 6) / size);
          cz++
        ) {
          for (
            let cx = Math.floor((x - 6) / size);
            cx <= Math.floor((x + 6) / size);
            cx++
          ) {
            const key = `${cx},${cz}`;
            if (!cache.has(key))
              cache.set(key, generateVegetation(terrain, cx, cz));
            for (const d of cache.get(key)!) {
              if (d.kind !== "tree" && d.kind !== "rock") continue;
              if (
                Math.hypot(cx * size + d.x - x, cz * size + d.z - z) <
                (d.kind === "tree" ? 4.3 : 3.5) * d.scale + 0.7
              )
                valid = false;
            }
          }
        }
        if (valid) candidates.push(new Vector3(x, s.height, z));
      }
    }
  }
  if (!candidates.length)
    throw new Error(
      "No safe dry spawn found near the origin. Lower the sea level or change the terrain settings.",
    );
  return candidates;
}

/** Sparse geographic search finds a continent before refining nearby clear capsule positions. */
export function findSpawnCandidates(
  terrain: TerrainGenerator,
  limit = 20,
): Vector3[] {
  if (!(terrain.implementation instanceof ContinentalGenerator))
    return legacySpawnCandidates(terrain, limit);
  const candidates: Vector3[] = [],
    size = terrain.config.chunkSize,
    cache = new Map<string, Detail[]>(),
    base = terrain.implementation.base;
  const probe = (x: number, z: number): void => {
    const s = terrain.surface(x, z);
    if (s.height < terrain.waterLevel(x, z) + 4 || s.slope > 0.38) return;
    for (const [dx, dz] of [
      [2, 0],
      [-2, 0],
      [0, 2],
      [0, -2],
    ])
      if (Math.abs(terrain.height(x + dx, z + dz) - s.height) > 0.8) return;
    for (
      let cz = Math.floor((z - 7) / size);
      cz <= Math.floor((z + 7) / size);
      cz++
    )
      for (
        let cx = Math.floor((x - 7) / size);
        cx <= Math.floor((x + 7) / size);
        cx++
      ) {
        const key = `${cx},${cz}`;
        let details = cache.get(key);
        if (!details) {
          details = generateVegetation(terrain, cx, cz);
          cache.set(key, details);
          if (cache.size > 24) cache.delete(cache.keys().next().value!);
        }
        for (const d of details)
          if (
            (d.kind === "tree" || d.kind === "rock") &&
            Math.hypot(cx * size + d.x - x, cz * size + d.z - z) <
              (d.kind === "tree" ? 4.3 : 3.5) * d.scale + 0.7
          )
            return;
      }
    candidates.push(new Vector3(x, s.height, z));
  };
  for (
    let distance = 0;
    distance <= 12288 && candidates.length < limit;
    distance += 256
  ) {
    const angles = distance ? 16 : 1;
    for (let angle = 0; angle < angles && candidates.length < limit; angle++) {
      const a = (angle / angles) * Math.PI * 2,
        ax = Math.round(Math.cos(a) * distance) + 7,
        az = Math.round(Math.sin(a) * distance) + 7;
      if (base.height(ax, az) < terrain.config.seaLevel + 5) continue;
      const center = terrain.surface(ax, az);
      if (center.height < terrain.waterLevel(ax, az) + 4 || center.slope > 0.7)
        continue;
      for (
        let radius = 0;
        radius <= 96 && candidates.length < limit;
        radius += 16
      )
        for (
          let dz = -radius;
          dz <= radius && candidates.length < limit;
          dz += 16
        )
          for (
            let dx = -radius;
            dx <= radius && candidates.length < limit;
            dx += 16
          ) {
            if (radius && Math.max(Math.abs(dx), Math.abs(dz)) !== radius)
              continue;
            probe(ax + dx, az + dz);
          }
    }
  }
  if (!candidates.length)
    throw new Error(
      "No dry, clear land found within the bounded 12 km spawn search. Try another seed.",
    );
  return candidates;
}

export class PlayerSpawnManager {
  water?: (
    x: number,
    y: number,
    z: number,
  ) => import("../water/WaterVolumeSystem").WaterSample;
  undergroundStatus: (
    x: number,
    y: number,
    z: number,
  ) => "surface" | "ready" | "pending" | "invalid" = () => "surface";
  readonly anchor = new Vector3();
  ready = false;
  private candidates: Vector3[] = [];
  private index = 0;
  private preferredCount = 0;
  private terrainGenerator?: TerrainGenerator;
  constructor(
    private physics: PhysicsWorld,
    private terrainPhysics: TerrainPhysicsManager,
    private player: PlayerController,
  ) {}
  begin(
    terrain: TerrainGenerator,
    keepCandidate = false,
    preferred?: [number, number, number],
  ): void {
    this.terrainGenerator = terrain;
    if (!keepCandidate || !this.candidates.length)
      this.candidates = findSpawnCandidates(terrain);
    this.preferredCount = 0;
    if (preferred) {
      const [x, y, z] = preferred;
      const nearby = [
        [0, 0],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [1, 1],
        [-1, -1],
        [1, -1],
        [-1, 1],
      ].map(([dx, dz]) => new Vector3(x + dx, y + 0.2, z + dz));
      this.preferredCount = nearby.length;
      this.candidates = [...nearby, ...findSpawnCandidates(terrain)];
    }
    this.index = 0;
    this.anchor.copy(this.candidates[0]);
    this.ready = false;
    this.player.setEnabled(false);
    this.physics.resetClock();
    this.terrainPhysics.update(this.anchor);
  }
  trySpawn(): boolean {
    if (
      this.ready ||
      !this.terrainPhysics.hasSupport(this.anchor.x, this.anchor.z, 3)
    )
      return false;
    if (
      this.index < this.preferredCount &&
      this.water?.(this.anchor.x, this.anchor.y + 0.2, this.anchor.z).isInside
    ) {
      const pos = {
        x: this.anchor.x,
        y: this.anchor.y + this.player.height / 2,
        z: this.anchor.z,
      };
      if (
        !this.physics.world.intersectionWithShape(
          pos,
          { x: 0, y: 0, z: 0, w: 1 },
          this.player.collider.shape,
          undefined,
          PLAYER_QUERY,
          this.player.collider,
          this.player.body,
        )
      ) {
        this.player.teleport(this.anchor.x, this.anchor.y, this.anchor.z);
        this.ready = true;
        this.physics.resetClock();
        return true;
      }
    }
    const underground =
      this.index < this.preferredCount
        ? this.undergroundStatus(this.anchor.x, this.anchor.y, this.anchor.z)
        : "surface";
    if (underground === "pending") return false;
    if (underground === "invalid") {
      this.index++;
      this.anchor.copy(this.candidates[this.index]);
      this.terrainPhysics.update(this.anchor);
      return false;
    }
    const height = this.index < this.preferredCount ? 1 : 100;
    const hit =
      this.index < this.preferredCount
        ? this.physics.world.castRayAndGetNormal(
            new RAPIER.Ray(
              { x: this.anchor.x, y: this.anchor.y + height, z: this.anchor.z },
              { x: 0, y: -1, z: 0 },
            ),
            5,
            true,
            undefined,
            PLAYER_QUERY,
            this.player.collider,
            this.player.body,
          )
        : this.physics.ground(
            this.anchor.x,
            this.anchor.z,
            this.anchor.y + height,
          );
    if (!hit) {
      if (this.index < this.preferredCount) {
        this.index++;
        this.anchor.copy(this.candidates[this.index]);
        this.terrainPhysics.update(this.anchor);
      }
      return false;
    } // Wait for broadphase to include freshly attached terrain.
    if (hit.normal.y < Math.cos(Math.PI / 4)) {
      this.index++;
      if (this.index >= this.candidates.length)
        throw new Error(
          "Safe spawn candidates are obstructed. Try another seed or lower sea level.",
        );
      this.anchor.copy(this.candidates[this.index]);
      this.terrainPhysics.update(this.anchor);
      return false;
    }
    const groundY = this.anchor.y + height - hit.timeOfImpact;
    if (
      underground === "surface" &&
      groundY <
        (this.terrainGenerator?.waterLevel(this.anchor.x, this.anchor.z) ??
          -Infinity) +
          0.3
    ) {
      this.index++;
      if (this.index >= this.candidates.length)
        throw new Error("All safe spawn candidates are underwater.");
      this.anchor.copy(this.candidates[this.index]);
      this.terrainPhysics.update(this.anchor);
      return false;
    }
    const config = this.player.config;
    const obstruction = this.physics.world.intersectionWithShape(
      {
        x: this.anchor.x,
        y: groundY + 0.12 + config.standingHeight / 2,
        z: this.anchor.z,
      },
      { x: 0, y: 0, z: 0, w: 1 },
      new RAPIER.Capsule(
        config.standingHeight / 2 - config.radius,
        config.radius,
      ),
      undefined,
      PLAYER_QUERY,
      this.player.collider,
      this.player.body,
    );
    if (obstruction) {
      this.index++;
      if (this.index >= this.candidates.length)
        throw new Error(
          "No unobstructed spawn capsule found. Try another seed.",
        );
      this.anchor.copy(this.candidates[this.index]);
      this.terrainPhysics.update(this.anchor);
      return false;
    }
    this.player.teleport(this.anchor.x, groundY + 0.12, this.anchor.z);
    this.anchor.y = groundY;
    this.ready = true;
    this.physics.resetClock();
    return true;
  }
}
