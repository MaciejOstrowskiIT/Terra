import { stationRegistry } from "../crafting/StationRegistry";
import RAPIER from "@dimforge/rapier3d-compat";
import { groups, Layers, type PhysicsWorld } from "../physics/PhysicsWorld";
import {
  buildingRegistry,
  triangleFootprint,
  type BuildingType,
  type Vec3,
} from "./BuildingRegistry";
import { worldPoint, rotatePoint } from "./BuildingSnapping";
import type {
  BuildingPlacement,
  PlacedBuilding,
  PlacementResult,
} from "./BuildingTypes";
import type { BuildingService } from "./BuildingService";
import type { InteractionSystem } from "../interaction/InteractionSystem";
import type { LadderTarget } from "../player/LadderClimbing";
interface CachedShape {
  solid: RAPIER.Shape;
  probe: RAPIER.Shape;
  center: Vec3;
  pitch: number;
  door: boolean;
}
export interface ShapePose {
  position: {
    x: number;
    y: number;
    z: number;
  };
  rotation: {
    x: number;
    y: number;
    z: number;
    w: number;
  };
  shape: RAPIER.Shape;
  probe: RAPIER.Shape;
}
export function rotation(
  yaw: number,
  pitch = 0,
): {
  x: number;
  y: number;
  z: number;
  w: number;
} {
  const s = Math.sin(yaw / 2),
    c = Math.cos(yaw / 2),
    sp = Math.sin(pitch / 2),
    cp = Math.cos(pitch / 2);
  return { x: c * sp, y: s * cp, z: -s * sp, w: c * cp };
}
export function terrainPlacementCheck(
  p: BuildingPlacement,
  samples: {
    height: number;
    normalY: number;
  }[],
): PlacementResult {
  const d = buildingRegistry.get(p.type)!;
  if (
    !samples.length ||
    samples.some((s) => !Number.isFinite(s.height) || s.normalY < 0.92)
  )
    return { ok: false, error: "Terrain is too steep or not loaded." };
  const low = Math.min(...samples.map((s) => s.height)),
    high = Math.max(...samples.map((s) => s.height));
  if (d.foundation) {
    if (high - low > 0.72)
      return { ok: false, error: "Terrain is too uneven for this foundation." };
    if (p.position[1] < high + 0.04)
      return {
        ok: false,
        error: "Foundation deck would be buried in terrain.",
      };
    if (p.position[1] - 3.9 > low + 0.04)
      return {
        ok: false,
        error: "Foundation supports reach at most 3.9 m down to solid terrain.",
      };
    // Derived on both client and server, never accepted as a client-supplied size.
    p.foundationDepth = Math.max(
      0.9,
      Math.min(3.9, Math.ceil((p.position[1] - low + 0.02) * 10) / 10),
    );
  } else if (
    high - low > 0.18 ||
    p.position[1] < high - 0.02 ||
    p.position[1] > high + 0.2
  )
    return {
      ok: false,
      error: "Place this item on a level supported surface.",
    };
  return { ok: true };
}
export function pointInsideDeck(point: Vec3, parent: PlacedBuilding): boolean {
  const d = buildingRegistry.get(parent.type)!;
  if (
    !["foundation", "triangle-foundation", "floor", "triangle-floor"].includes(
      parent.type,
    ) &&
    !d.opening
  )
    return false;
  const local = rotatePoint(
      [point[0] - parent.position[0], 0, point[2] - parent.position[2]],
      -parent.yaw,
    ),
    vertices = d.footprint;
  if (
    d.opening &&
    Math.abs(local[0] - d.opening.center[0]) < d.opening.width / 2 &&
    Math.abs(local[2] - d.opening.center[1]) < d.opening.depth / 2
  )
    return false;
  let sign = 0;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i],
      b = vertices[(i + 1) % vertices.length],
      cross =
        (b[0] - a[0]) * (local[2] - a[1]) - (b[1] - a[1]) * (local[0] - a[0]);
    if (Math.abs(cross) < 0.02) continue;
    const current = Math.sign(cross);
    if (sign && sign !== current) return false;
    sign = current;
  }
  return true;
}
export class BuildingPhysics {
  readonly active = new Map<string, RAPIER.Collider[]>();
  readonly colliderOwners = new Map<number, string>();
  private shapes = new Map<BuildingType, CachedShape[]>();
  private foundationShapes = new Map<string, CachedShape[]>();
  private doorProgress = new Map<string, number>();
  onInteract: (id: string) => void = () => {};
  constructor(
    readonly physics: PhysicsWorld,
    private service: BuildingService,
    private interaction?: InteractionSystem,
  ) {
    for (const d of buildingRegistry.all())
      this.shapes.set(
        d.id,
        d.collisions.map((part) => {
          if (part.kind === "triangle") {
            const points = new Float32Array(
              triangleFootprint.flatMap((p) => [
                p[0],
                -part.half[1] * 2,
                p[1],
                p[0],
                0,
                p[1],
              ]),
            );
            const inset = new Float32Array(
              triangleFootprint.flatMap((p) => [
                p[0] * 0.99,
                -part.half[1] * 2 + 0.01,
                p[1] * 0.99,
                p[0] * 0.99,
                -0.01,
                p[1] * 0.99,
              ]),
            );
            return {
              solid: new RAPIER.ConvexPolyhedron(points),
              probe: new RAPIER.ConvexPolyhedron(inset),
              center: [0, 0, 0] as Vec3,
              pitch: 0,
              door: false,
            };
          }
          if (part.kind === "roof") {
            const vertices = new Float32Array([
              -1.5, -0.08, -1.5, 1.5, -0.08, -1.5, 1.5, -0.08, 1.5, -1.5, -0.08,
              1.5, -1.5, 0, -1.5, 1.5, 0, -1.5, 1.5, 0, 1.5, -1.5, 0, 1.5, 0,
              0.85, 0,
            ]);
            const inset = new Float32Array(
              vertices.map((v, i) => (i % 3 === 1 ? v + 0.01 : v * 0.99)),
            );
            return {
              solid: new RAPIER.ConvexPolyhedron(vertices),
              probe: new RAPIER.ConvexPolyhedron(inset),
              center: [0, 0, 0] as Vec3,
              pitch: 0,
              door: false,
            };
          }
          if (part.kind === "stairs") {
            // A thin climbing surface bridges the twelve decorative treads. A
            // filled wedge would incorrectly block the usable space underneath.
            const vertices = new Float32Array(
              [-1, 1].flatMap((side) => [
                side * 0.7,
                0.08,
                1.5,
                side * 0.7,
                3,
                -1.5,
                side * 0.7,
                -0.1,
                1.5,
                side * 0.7,
                2.82,
                -1.5,
              ]),
            );
            const inset = new Float32Array(
              vertices.map((v, i) => (i % 3 === 0 ? v * 0.98 : v)),
            );
            return {
              solid: new RAPIER.ConvexPolyhedron(vertices),
              probe: new RAPIER.ConvexPolyhedron(inset),
              center: [0, 0, 0] as Vec3,
              pitch: 0,
              door: false,
            };
          }
          return {
            solid: new RAPIER.Cuboid(...part.half),
            probe: new RAPIER.Cuboid(
              ...(part.half.map((v) => Math.max(0.008, v - 0.012)) as Vec3),
            ),
            center: part.center,
            pitch: part.pitch ?? 0,
            door: part.kind === "door",
          };
        }),
      );
  }
  nearbyLadders(x: number, z: number): LadderTarget[] {
    const result: LadderTarget[] = [];
    for (const p of this.service.nearby(x, z, 2)) {
      const definition = buildingRegistry.get(p.type)?.climb;
      if (definition && this.active.has(p.id))
        result.push({ id: p.id, origin: p.position, yaw: p.yaw, definition });
    }
    return result;
  }
  poses(p: BuildingPlacement, progress?: number): ShapePose[] {
    if ("arrowPickup" in p && p.arrowPickup) return [];
    let shapes = this.shapes.get(p.type)!;
    const definition = buildingRegistry.get(p.type)!;
    if (
      definition.foundation &&
      definition.collisions.length === 1 &&
      p.foundationDepth &&
      p.foundationDepth > 0.9
    ) {
      const depth = Math.min(3.9, Math.ceil(p.foundationDepth * 10) / 10),
        key = `${p.type}:${depth}`;
      let cached = this.foundationShapes.get(key);
      if (!cached) {
        const extra = depth - 0.9;
        cached = [
          ...shapes,
          ...definition.footprint.map(([x, z]): CachedShape => ({
            solid: new RAPIER.Cuboid(0.11, (extra + 0.04) / 2, 0.11),
            probe: new RAPIER.Cuboid(0.1, (extra + 0.02) / 2, 0.1),
            center: [x * 0.91, -0.88 - extra / 2, z * 0.91],
            pitch: 0,
            door: false,
          })),
        ];
        this.foundationShapes.set(key, cached);
      }
      shapes = cached;
    }
    return shapes.map((c) => {
      let center = c.center,
        yaw = p.yaw,
        pitch = c.pitch;
      const hinge = buildingRegistry.get(p.type)?.hinge;
      if (hinge) {
        const angle =
          (progress ?? ((p as PlacedBuilding).doorOpen ? 1 : 0)) * hinge.angle;
        if (hinge.axis === "x") {
          const [x, y, z] = center;
          center = [
            x,
            Math.cos(angle) * y - Math.sin(angle) * z,
            Math.sin(angle) * y + Math.cos(angle) * z,
          ];
          pitch += angle;
        } else {
          center = rotatePoint(center, angle);
          yaw += angle;
        }
        center = center.map((v, i) => v + hinge.pivot[i]) as Vec3;
      } else if (c.door) {
        const angle =
            ((progress ?? ((p as PlacedBuilding).doorOpen ? 1 : 0)) * Math.PI) /
            2,
          offset = rotatePoint([0.78, 1.28, 0], angle);
        center = [-0.8 + offset[0], offset[1], 0.04 + offset[2]];
        yaw += angle;
      }
      const point = worldPoint(center, p.position, p.yaw);
      return {
        position: { x: point[0], y: point[1], z: point[2] },
        rotation: rotation(yaw, pitch),
        shape: c.solid,
        probe: c.probe,
      };
    });
  }
  reconcile(pieces: PlacedBuilding[]): void {
    const wanted = new Set(pieces.map((p) => p.id));
    for (const id of this.active.keys()) if (!wanted.has(id)) this.remove(id);
    for (const p of pieces) {
      if (this.active.has(p.id)) continue;
      const colliders: RAPIER.Collider[] = [];
      if (p.arrowPickup) {
        const d = p.arrowPickup.direction;
        const collider = this.physics.world.createCollider(
          RAPIER.ColliderDesc.ball(0.22)
            .setTranslation(
              p.position[0] - d[0] * 0.28,
              p.position[1] - d[1] * 0.28,
              p.position[2] - d[2] * 0.28,
            )
            .setSensor(true)
            .setCollisionGroups(groups(Layers.food, Layers.player)),
        );
        colliders.push(collider);
        this.interaction?.targets.set(collider.handle, {
          prompt: `Pick up ${p.arrowPickup.itemId === "stone-arrow" ? "Stone Arrow" : "Wooden Arrow"}`,
          interact: () => this.onInteract(p.id),
        });
        this.active.set(p.id, colliders);
        continue;
      }
      for (const pose of this.poses(p)) {
        const collider = this.physics.world.createCollider(
          new RAPIER.ColliderDesc(pose.shape)
            .setTranslation(pose.position.x, pose.position.y, pose.position.z)
            .setRotation(pose.rotation)
            .setCollisionGroups(groups(Layers.building))
            .setFriction(0.85),
        );
        colliders.push(collider);
        this.colliderOwners.set(collider.handle, p.id);
        if (
          this.interaction &&
          ([
            "door",
            "campfire",
            "storage-box",
            "sleeping-bag",
            "loot-bag",
          ].includes(p.type) ||
            stationRegistry.get(p.type) ||
            buildingRegistry.get(p.type)?.hinge ||
            buildingRegistry.get(p.type)?.climb)
        ) {
          const id = p.id,
            service = this.service;
          this.interaction.targets.set(collider.handle, {
            range: stationRegistry.get(p.type)?.interactionRange,
            get prompt() {
              const current = service.get(id);
              if (current && buildingRegistry.get(current.type)?.climb)
                return "Walk onto ladder · Look up / down + W · Space release";
              if (current && buildingRegistry.get(current.type)?.hinge)
                return current.doorOpen
                  ? "Close floor hatch"
                  : "Open floor hatch";
              return current && stationRegistry.get(current.type)
                ? `Use ${stationRegistry.get(current.type)!.name}`
                : current?.type === "door"
                  ? current.doorOpen
                    ? "Close wooden door"
                    : "Open wooden door"
                  : current?.type === "campfire"
                    ? "Manage campfire"
                    : current?.type === "sleeping-bag"
                      ? "Bind respawn point"
                      : current?.type === "loot-bag"
                        ? "Recover lost belongings"
                        : "Open wooden storage box";
            },
            interact: () => this.onInteract(id),
          });
        }
      }
      this.active.set(p.id, colliders);
      if (p.type === "door" || buildingRegistry.get(p.type)?.hinge)
        this.doorProgress.set(p.id, p.doorOpen ? 1 : 0);
    }
  }
  animateDoor(p: PlacedBuilding, progress: number): void {
    this.doorProgress.set(p.id, progress);
    const poses = this.poses(p, progress);
    this.active.get(p.id)?.forEach((c, i) => {
      c.setTranslation(poses[i].position);
      c.setRotation(poses[i].rotation);
    });
  }
  validate(p: BuildingPlacement, player: RAPIER.Collider): PlacementResult {
    if (p.type === "stairs" && p.snap?.childSocket === "top-landing") {
      const foot = worldPoint([0, 0, 1.35], p.position, p.yaw),
        from = foot[1] + 3.25;
      const ground = this.physics.ground(foot[0], foot[2], from);
      if (ground && from - ground.timeOfImpact > foot[1] + 0.15)
        return {
          ok: false,
          error: "The lower stair landing would be buried in terrain.",
        };
    }
    const parent = p.snap ? this.service.get(p.snap.parentId) : undefined;
    const socket = parent
      ? buildingRegistry
          .get(parent.type)
          ?.sockets.find((s) => s.id === p.snap?.parentSocket)
      : undefined;
    const wallJoint =
      socket?.type === "wall-side" || socket?.type === "wall-stack";
    const ignored = wallJoint
      ? undefined
      : (p.snap?.parentId ?? (!p.grounded ? p.supportIds[0] : undefined));
    const nearby = this.service
      .nearby(p.position[0], p.position[2], 6)
      .filter(
        (other) =>
          Math.hypot(
            other.position[0] - p.position[0],
            other.position[2] - p.position[2],
          ) < 6 && Math.abs(other.position[1] - p.position[1]) < 6,
      );
    for (const pose of this.poses(p)) {
      if (
        player.isEnabled() &&
        player.intersectsShape(pose.probe, pose.position, pose.rotation)
      )
        return { ok: false, error: "This piece intersects the player." };
      if (
        this.physics.world.intersectionWithShape(
          pose.position,
          pose.rotation,
          pose.probe,
          undefined,
          groups(Layers.player, Layers.obstacle | Layers.interactable),
        )
      )
        return {
          ok: false,
          error: "Blocked by a tree, boulder or solid object.",
        };
      for (const other of nearby) {
        if (other.id === ignored) continue;
        if (this.authoredJoint(p, other)) continue;
        // Decks and roof beams seat slightly into the tops of all supporting
        // walls/pillars. This small authored joint is not a blocking overlap.
        if (
          (p.type === "floor" ||
            p.type === "roof" ||
            buildingRegistry.get(p.type)?.opening) &&
          ["wall", "doorway", "pillar"].includes(other.type) &&
          Math.abs(other.position[1] + 3 - p.position[1]) < 0.025
        )
          continue;
        for (const occupied of this.poses(
          other,
          this.doorProgress.get(other.id),
        ))
          if (
            pose.probe.intersectsShape(
              pose.position,
              pose.rotation,
              occupied.shape,
              occupied.position,
              occupied.rotation,
            )
          )
            return { ok: false, error: "Overlaps another building piece." };
      }
    }
    return { ok: true };
  }
  validateDoorToggle(
    p: PlacedBuilding,
    player: RAPIER.Collider,
    progress?: number,
  ): PlacementResult {
    const start = this.doorProgress.get(p.id) ?? (p.doorOpen ? 1 : 0),
      end = progress ?? (p.doorOpen ? 0 : 1);
    const nearby = this.service
      .nearby(p.position[0], p.position[2], 4)
      .filter((other) => other.id !== p.id && other.id !== p.snap?.parentId);
    for (let i = 1; i <= 12; i++)
      for (const pose of this.poses(p, start + ((end - start) * i) / 12)) {
        if (
          player.isEnabled() &&
          player.intersectsShape(pose.probe, pose.position, pose.rotation)
        )
          return { ok: false, error: "Move clear of the swinging door first." };
        if (
          this.physics.world.intersectionWithShape(
            pose.position,
            pose.rotation,
            pose.probe,
            undefined,
            groups(Layers.player, Layers.obstacle | Layers.interactable),
          )
        )
          return { ok: false, error: "A solid object blocks the door swing." };
        for (const other of nearby)
          for (const occupied of this.poses(
            other,
            this.doorProgress.get(other.id),
          ))
            if (
              pose.probe.intersectsShape(
                pose.position,
                pose.rotation,
                occupied.probe,
                occupied.position,
                occupied.rotation,
              )
            )
              return {
                ok: false,
                error: "A building piece blocks the door swing.",
              };
      }
    return { ok: true };
  }
  private authoredJoint(a: BuildingPlacement, b: PlacedBuilding): boolean {
    // Identical tolerance whichever piece was built first. Solid intersections
    // above the seating plane still go through the normal shape checks.
    const isDeck = (p: BuildingPlacement) =>
      p.type === "floor" ||
      p.type === "triangle-floor" ||
      p.type === "roof" ||
      Boolean(buildingRegistry.get(p.type)?.opening);
    const cap = (p: BuildingPlacement) =>
      ["wall", "doorway", "pillar", "stairs"].includes(p.type);
    if (
      (isDeck(a) &&
        cap(b) &&
        Math.abs(a.position[1] - b.position[1] - 3) < 0.025) ||
      (isDeck(b) &&
        cap(a) &&
        Math.abs(b.position[1] - a.position[1] - 3) < 0.025)
    )
      return true;
    if (Math.abs(a.position[1] - b.position[1]) > 0.025) return false;
    const isStair = (p: BuildingPlacement) =>
      p.type === "stairs" || buildingRegistry.get(p.type)?.model === "stairs";
    const stair = isStair(a) ? a : isStair(b) ? b : null,
      deck = stair === a ? b : a;
    if (
      stair?.snap &&
      (deck.type === "foundation" ||
        deck.type === "floor" ||
        buildingRegistry.get(deck.type)?.opening)
    ) {
      const parent = this.service.get(stair.snap.parentId);
      if (
        parent &&
        buildingRegistry
          .get(parent.type)
          ?.sockets.some(
            (s) =>
              s.id === stair.snap!.parentSocket && s.type === "stairs-opening",
          )
      )
        return true;
    }
    const wall = (type: BuildingType) => type === "wall" || type === "doorway";
    if (
      wall(a.type) &&
      wall(b.type) &&
      Math.abs(Math.sin(a.yaw - b.yaw)) > 0.05
    ) {
      return [-1.5, 1.5].some((x) =>
        [-1.5, 1.5].some((y) => {
          const p = worldPoint([x, 0, 0], a.position, a.yaw),
            q = worldPoint([y, 0, 0], b.position, b.yaw);
          return Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.025;
        }),
      );
    }
    const post = a.type === "pillar" ? a : b.type === "pillar" ? b : null,
      side = wall(a.type) ? a : wall(b.type) ? b : null;
    return Boolean(
      post &&
      side &&
      [-1.5, 1.5].some((x) => {
        const p = worldPoint([x, 0, 0], side.position, side.yaw);
        return (
          Math.hypot(p[0] - post.position[0], p[2] - post.position[2]) < 0.025
        );
      }),
    );
  }
  remove(id: string): void {
    for (const collider of this.active.get(id) ?? []) {
      this.interaction?.targets.delete(collider.handle);
      this.colliderOwners.delete(collider.handle);
      this.physics.world.removeCollider(collider, false);
    }
    this.active.delete(id);
    this.doorProgress.delete(id);
  }
  clear(): void {
    for (const id of this.active.keys()) this.remove(id);
  }
}
