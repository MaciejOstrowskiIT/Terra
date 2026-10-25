import { itemRegistry } from "../items/ItemRegistry";
import { vehicleRegistry } from "../vehicles/VehicleRegistry";
import { stationRegistry } from "../crafting/StationRegistry";

export type Vec3 = [number, number, number];
export type BuildingType =
  | "wooden-boat"
  | "bicycle"
  | "foundation"
  | "triangle-foundation"
  | "floor"
  | "triangle-floor"
  | "wall"
  | "doorway"
  | "door"
  | "roof"
  | "stairs"
  | "pillar"
  | "storage-box"
  | "campfire"
  | "sleeping-bag"
  | "loot-bag"
  | "torch"
  | "hatch-frame"
  | "hatch"
  | "ladder"
  | "stair-opening"
  | `${string}:${string}`;
export type SocketType =
  | "foundation-edge"
  | "wall-base"
  | "wall-side"
  | "wall-stack"
  | "upper-edge"
  | "corner"
  | "pillar-top"
  | "stairs-top"
  | "deck-edge"
  | "door-opening"
  | "hatch-opening"
  | "ladder-mount"
  | "ladder-top"
  | "stairs-opening";

export interface FloorOpening {
  width: number;
  depth: number;
  center: [number, number];
}

export interface BuildingHinge {
  pivot: Vec3;
  axis: "x" | "y";
  angle: number;
}

export interface ClimbDefinition {
  height: number;
  width: number;
  offset: Vec3;
  speed: number;
  stamina: number;
  reach: number;
  topExit: Vec3;
  bottomExit: Vec3;
}

export interface SnapPoint {
  id: string;
  type: SocketType;
  position: Vec3;
  yaw: number;
}

export interface Connector {
  id: string;
  target: SocketType;
  position: Vec3;
  yaw: number;
  opposite: boolean;
  rotationStep?: number;
}

export interface CollisionShape {
  half: Vec3;
  center: Vec3;
  pitch?: number;
  kind?: "triangle" | "door" | "roof" | "stairs";
}

export interface BuildingDefinition {
  vehicle?: string;
  model?:
    | "floor"
    | "wall"
    | "doorway"
    | "door"
    | "roof"
    | "stairs"
    | "pillar"
    | "hatch-frame"
    | "hatch"
    | "ladder"
    | "stair-opening";
  category?: "Floors" | "Vertical Access" | "Doors & Hatches" | "Structures";
  opening?: FloorOpening;
  hinge?: BuildingHinge;
  climb?: ClimbDefinition;
  id: BuildingType;
  name: string;
  icon: string;
  description: string;
  health: number;
  costs: {
    itemId: string;
    quantity: number;
  }[];
  itemId?: string;
  containerSlots?: number;
  hidden?: boolean;
  refund: {
    itemId: string;
    quantity: number;
  }[];
  terrain: boolean;
  foundation: boolean;
  footprint: [number, number][];
  sockets: SnapPoint[];
  connectors: Connector[];
  collisions: CollisionShape[];
}

const PI = Math.PI,
  H = Math.sqrt(3) * 1.5;
export const squareFootprint: [number, number][] = [
  [-1.5, -1.5],
  [1.5, -1.5],
  [1.5, 1.5],
  [-1.5, 1.5],
];
export const triangleFootprint: [number, number][] = [
  [-1.5, -H / 3],
  [1.5, -H / 3],
  [0, (2 * H) / 3],
];

function edges(points: [number, number][]): SnapPoint[] {
  return points.map((p, i) => {
    const q = points[(i + 1) % points.length],
      dx = q[0] - p[0],
      dz = q[1] - p[1];
    return {
      id: `edge-${i}`,
      type: "foundation-edge",
      position: [(p[0] + q[0]) / 2, 0, (p[1] + q[1]) / 2],
      yaw: Math.atan2(-dz, dx),
    };
  });
}

function deckSockets(
  points: [number, number][],
  foundation: boolean,
): SnapPoint[] {
  const list = edges(points),
    result: SnapPoint[] = [];
  for (const e of list) {
    if (foundation) result.push(e);
    result.push(
      { ...e, id: e.id + "-wall", type: "wall-base" },
      { ...e, id: e.id + "-deck", type: "deck-edge" },
    );
  }
  points.forEach((p, i) =>
    result.push({
      id: `corner-${i}`,
      type: "corner",
      position: [p[0], 0, p[1]],
      yaw: 0,
    }),
  );
  return result;
}

const edgeConnectors = (
  points: [number, number][],
  target: SocketType,
  opposite: boolean,
): Connector[] =>
  edges(points).map((e) => ({
    position: e.position,
    yaw: e.yaw,
    id: `${target}-${e.id}`,
    target,
    opposite,
  }));
const box = (half: Vec3, center: Vec3, pitch?: number): CollisionShape => ({
  half,
  center,
  ...(pitch === undefined ? {} : { pitch }),
});

export class BuildingRegistry {
  private entries = new Map<BuildingType, BuildingDefinition>();
  private stationIds = new Set<BuildingType>();

  removeVehicle(id: string): void { const d = this.get(id); if (d?.vehicle) this.entries.delete(d.id); }

  removeStations(): void {
    for (const id of this.stationIds) this.entries.delete(id);
    this.stationIds.clear();
  }

  registerStation(d: BuildingDefinition): void {
    this.register(d);
    this.stationIds.add(d.id);
  }

  replaceAll(definitions: BuildingDefinition[]): void {
    this.entries.clear();
    this.stationIds.clear();
    for (const d of definitions) this.register(structuredClone(d));
  }

  register(d: BuildingDefinition): void {
    if (this.entries.has(d.id) || d.costs.some((c) => c.quantity <= 0))
      throw new Error("Invalid building definition");
    this.entries.set(
      d.id,
      d.opening
        ? { ...d, collisions: openingCollisions(d.opening) }
        : d.climb
          ? {
              ...d,
              collisions: ladderCollisions(d.climb),
            }
          : d,
    );
  }

  get(id: string): BuildingDefinition | undefined {
    return this.entries.get(id as BuildingType);
  }

  buildable(): readonly BuildingDefinition[] {
    return this.all().filter((d) => !d.hidden);
  }

  all(): readonly BuildingDefinition[] {
    return [...this.entries.values()];
  }
}

export const buildingRegistry = new BuildingRegistry();
const define = (
  id: BuildingType,
  name: string,
  wood: number,
  options: Partial<BuildingDefinition>,
) => {
  const costs = wood ? [{ itemId: "wood", quantity: wood }] : [];
  buildingRegistry.register({
    id,
    name,
    icon: id,
    description: "Modular timber construction.",
    health: 200,
    costs,
    refund: costs,
    terrain: false,
    foundation: false,
    footprint: squareFootprint,
    sockets: [],
    connectors: [],
    collisions: [],
    ...options,
  });
};
define("foundation", "Square foundation", 30, {
  description: "3 × 3 m · anchored to gentle terrain",
  terrain: true,
  foundation: true,
  sockets: deckSockets(squareFootprint, true),
  connectors: edgeConnectors(squareFootprint, "foundation-edge", true),
  collisions: [box([1.5, 0.45, 1.5], [0, -0.45, 0])],
});
define("triangle-foundation", "Triangle foundation", 20, {
  description: "3 m edges · compatible with square foundations",
  terrain: true,
  foundation: true,
  footprint: triangleFootprint,
  sockets: deckSockets(triangleFootprint, true),
  connectors: edgeConnectors(triangleFootprint, "foundation-edge", true),
  collisions: [{ ...box([1.5, 0.45, H / 2], [0, -0.45, 0]), kind: "triangle" }],
});
define("floor", "Wooden floor", 20, {
  description: "3 × 3 m · requires an upper support",
  sockets: deckSockets(squareFootprint, false),
  connectors: [
    ...edgeConnectors(squareFootprint, "upper-edge", false),
    ...edgeConnectors(squareFootprint, "deck-edge", true),
    ...edgeConnectors(squareFootprint, "stairs-top", true),
    ...squareFootprint.map((p, i) => ({
      id: `pillar-${i}`,
      target: "pillar-top" as const,
      position: [p[0], 0, p[1]] as Vec3,
      yaw: 0,
      opposite: false,
    })),
  ],
  collisions: [box([1.5, 0.08, 1.5], [0, -0.08, 0])],
});
define("triangle-floor", "Triangle floor", 15, {
  category: "Floors",
  description: "3 m edges · upper floors, walls and triangular extensions",
  footprint: triangleFootprint,
  sockets: deckSockets(triangleFootprint, false),
  connectors: [
    ...edgeConnectors(triangleFootprint, "upper-edge", false),
    ...edgeConnectors(triangleFootprint, "deck-edge", true),
    ...edgeConnectors(triangleFootprint, "stairs-top", true),
    ...triangleFootprint.map((p, i) => ({
      id: `pillar-${i}`,
      target: "pillar-top" as const,
      position: [p[0], 0, p[1]] as Vec3,
      yaw: 0,
      opposite: false,
    })),
  ],
  collisions: [{ ...box([1.5, 0.08, H / 2], [0, -0.08, 0]), kind: "triangle" }],
});
const wallSockets: SnapPoint[] = [
  { id: "ladder-front", type: "ladder-mount", position: [0, 0, -0.75], yaw: 0 },
  { id: "ladder-back", type: "ladder-mount", position: [0, 0, 0.75], yaw: PI },
  { id: "top", type: "upper-edge", position: [0, 3, 0], yaw: 0 },
  { id: "wall-top", type: "wall-stack", position: [0, 3, 0], yaw: 0 },
  { id: "wall-left", type: "wall-side", position: [-1.5, 1.5, 0], yaw: PI },
  { id: "wall-right", type: "wall-side", position: [1.5, 1.5, 0], yaw: 0 },
];
const base: Connector[] = [
  {
    id: "base",
    target: "wall-base",
    position: [0, 0, 0],
    yaw: 0,
    opposite: false,
    rotationStep: PI / 2,
  },
  {
    id: "wall-foot",
    target: "wall-stack",
    position: [0, 0, 0],
    yaw: 0,
    opposite: false,
    rotationStep: PI / 2,
  },
  {
    id: "wall-start",
    target: "wall-side",
    position: [-1.5, 1.5, 0],
    yaw: 0,
    opposite: false,
    rotationStep: PI / 2,
  },
];
define("wall", "Wooden wall", 15, {
  description: "3 × 3 m · wall sides, wall tops or deck edges",
  sockets: wallSockets,
  connectors: base,
  collisions: [box([1.5, 1.5, 0.09], [0, 1.5, 0])],
});
define("doorway", "Wooden doorway", 15, {
  description: "3 × 3 m · clear 1.6 m opening",
  sockets: [
    ...wallSockets,
    { id: "opening", type: "door-opening", position: [0, 0, 0], yaw: 0 },
  ],
  connectors: base,
  collisions: [
    box([0.35, 1.5, 0.12], [-1.15, 1.5, 0]),
    box([0.35, 1.5, 0.12], [1.15, 1.5, 0]),
    box([0.8, 0.2, 0.12], [0, 2.8, 0]),
  ],
});
define("door", "Wooden door", 10, {
  description: "Hinged door · R swaps hinge side",
  health: 150,
  connectors: [
    {
      id: "hinge",
      target: "door-opening",
      position: [0, 0, 0],
      yaw: 0,
      opposite: false,
      rotationStep: PI,
    },
  ],
  collisions: [{ ...box([0.78, 1.28, 0.065], [0, 1.28, 0.04]), kind: "door" }],
});
define("roof", "Wooden roof", 20, {
  description: "3 × 3 m · hipped timber shelter",
  connectors: edgeConnectors(squareFootprint, "upper-edge", false),
  collisions: [{ ...box([1.5, 0.45, 1.5], [0, 0.4, 0]), kind: "roof" }],
});
define("stairs", "Wooden stairs", 25, {
  description: "Twelve 25 cm steps · rises 3 m",
  sockets: [
    { id: "landing", type: "stairs-top", position: [0, 3, -1.5], yaw: 0 },
  ],
  connectors: [
    {
      id: "bottom",
      target: "deck-edge",
      position: [0, 0, 1.5],
      yaw: PI,
      opposite: true,
      rotationStep: PI / 2,
    },
  ],
  collisions: [
    {
      ...box([0.7, 1.5, 1.5], [0, 1.5, 0]),
      kind: "stairs",
    },
    box([0.06, Math.sqrt(18) / 2, 0.08], [-0.62, 1.35, 0], -PI / 4),
    box([0.06, Math.sqrt(18) / 2, 0.08], [0.62, 1.35, 0], -PI / 4),
  ],
});
// Additional top anchor preserves every existing stair snap ID and orientation.
buildingRegistry
  .get("stairs")!
  .connectors.push({
    id: "top-landing",
    target: "deck-edge",
    position: [0, 3, -1.5],
    yaw: 0,
    opposite: true,
    rotationStep: PI / 2,
  });
// The original stair anchors remain unchanged for existing bases.
buildingRegistry.get("stairs")!.connectors.push({
  id: "through-opening",
  target: "stairs-opening",
  position: [0, 3, 0],
  yaw: 0,
  opposite: false,
  rotationStep: PI * 2,
});

export function openingCollisions(o: FloorOpening): CollisionShape[] {
  const x0 = o.center[0] - o.width / 2,
    x1 = o.center[0] + o.width / 2,
    z0 = o.center[1] - o.depth / 2,
    z1 = o.center[1] + o.depth / 2;
  return [
    [-1.5, x0, -1.5, 1.5],
    [x1, 1.5, -1.5, 1.5],
    [x0, x1, -1.5, z0],
    [x0, x1, z1, 1.5],
  ]
    .filter(([a, b, c, d]) => b - a > 0.001 && d - c > 0.001)
    .map(([a, b, c, d]) =>
      box([(b - a) / 2, 0.12, (d - c) / 2], [(a + b) / 2, -0.12, (c + d) / 2]),
    );
}

export function ladderCollisions(c: ClimbDefinition): CollisionShape[] {
  const h = c.height - 0.15,
    w = c.width,
    at = (x: number, y: number, z: number): Vec3 => [
      x + c.offset[0],
      y + c.offset[1],
      z + c.offset[2],
    ];
  return [
    box([0.045, h / 2, 0.045], at(-w / 2 - 0.05, h / 2, 0.55)),
    box([0.045, h / 2, 0.045], at(w / 2 + 0.05, h / 2, 0.55)),
    box([w / 2, c.height / 2 - 0.1, 0.035], at(0, c.height / 2 - 0.1, 0.58)),
  ];
}

for (const [id, name, opening] of [
  [
    "hatch-frame",
    "Floor Hatch Frame",
    { width: 1.4, depth: 1.6, center: [0, 0] },
  ],
  [
    "stair-opening",
    "Stair Opening Floor",
    { width: 1.8, depth: 2.7, center: [0, -0.15] },
  ],
] as const) {
  const o: FloorOpening = {
    width: opening.width,
    depth: opening.depth,
    center: [...opening.center],
  };
  const floor = buildingRegistry.get("floor")!;
  define(id, name, 20, {
    category: "Floors",
    opening: o,
    description:
      id === "hatch-frame"
        ? "3 × 3 m · real opening · accepts a hatch and ladder"
        : "3 × 3 m · stairwell opens onto the neighbouring landing",
    sockets: [
      ...structuredClone(floor.sockets),
      ...(id === "hatch-frame"
        ? [
            {
              id: "hatch",
              type: "hatch-opening" as const,
              position: [0, 0, 0] as Vec3,
              yaw: Math.PI,
            },
            {
              id: "ladder",
              type: "ladder-top" as const,
              position: [0, 0, 0.25] as Vec3,
              yaw: 0,
            },
          ]
        : [
            {
              id: "stair-run",
              type: "stairs-opening" as const,
              position: [0, 0, 0] as Vec3,
              yaw: 0,
            },
          ]),
    ],
    connectors: structuredClone(floor.connectors),
    collisions: openingCollisions(o),
  });
}
define("hatch", "Hatch Door", 10, {
  category: "Doors & Hatches",
  description: "E opens or closes · keep the hinge swing clear",
  health: 150,
  hinge: { pivot: [0, 0, 0.8], axis: "x", angle: PI / 2 },
  connectors: [
    {
      id: "hinge",
      target: "hatch-opening",
      position: [0, 0, 0],
      yaw: 0,
      opposite: false,
      rotationStep: PI * 2,
    },
  ],
  collisions: [box([0.68, 0.05, 0.78], [0, -0.05, -0.8])],
});
define("ladder", "Wooden Ladder", 12, {
  category: "Vertical Access",
  description: "E attach · W / S climb · Space release",
  climb: {
    height: 3,
    width: 0.9,
    offset: [0, 0, 0],
    speed: 5,
    stamina: 5,
    reach: 1.6,
    topExit: [0, 3, 0.88],
    bottomExit: [0, 0, -0.8],
  },
  connectors: [
    {
      id: "wall",
      target: "ladder-mount",
      position: [0, 0, 0],
      yaw: 0,
      opposite: false,
      rotationStep: PI * 2,
    },
    {
      id: "hatch-top",
      target: "ladder-top",
      position: [0, 3, 0],
      yaw: 0,
      opposite: false,
      rotationStep: PI * 2,
    },
  ],
  footprint: [
    [-0.55, -0.4],
    [0.55, -0.4],
    [0.55, 0.65],
    [-0.55, 0.65],
  ],
  collisions: [
    box([0.045, 1.425, 0.045], [-0.5, 1.425, 0.55]),
    box([0.045, 1.425, 0.045], [0.5, 1.425, 0.55]),
    box([0.5, 1.4, 0.035], [0, 1.4, 0.58]),
  ],
});
define("pillar", "Wooden pillar", 8, {
  description: "3 m beam · corner support for upper floors",
  sockets: [{ id: "top", type: "pillar-top", position: [0, 3, 0], yaw: 0 }],
  connectors: [
    {
      id: "foot",
      target: "corner",
      position: [0, 0, 0],
      yaw: 0,
      opposite: false,
      rotationStep: PI / 2,
    },
  ],
  collisions: [box([0.11, 1.5, 0.11], [0, 1.5, 0])],
});
define("storage-box", "Wooden storage box", 0, {
  containerSlots: 18,
  description: "18 slots · place the crafted item",
  itemId: "wooden-storage-box",
  refund: [{ itemId: "wood", quantity: 20 }],
  terrain: true,
  health: 150,
  footprint: [
    [-0.62, -0.42],
    [0.62, -0.42],
    [0.62, 0.42],
    [-0.62, 0.42],
  ],
  collisions: [box([0.62, 0.43, 0.42], [0, 0.43, 0])],
});
define("campfire", "Campfire", 0, {
  containerSlots: 4,
  description: "Fuel, cooking and warm light · E to manage",
  itemId: "campfire",
  refund: [
    { itemId: "stone", quantity: 10 },
    { itemId: "wood", quantity: 5 },
  ],
  terrain: true,
  health: 100,
  footprint: [
    [-0.55, -0.55],
    [0.55, -0.55],
    [0.55, 0.55],
    [-0.55, 0.55],
  ],
  collisions: [box([0.5, 0.16, 0.5], [0, 0.16, 0])],
});

define("sleeping-bag", "Sleeping bag", 0, {
  description: "E to bind your respawn point",
  itemId: "sleeping-bag",
  terrain: true,
  health: 100,
  footprint: [
    [-0.48, -1],
    [0.48, -1],
    [0.48, 1],
    [-0.48, 1],
  ],
  collisions: [box([0.48, 0.09, 1], [0, 0.09, 0])],
});
define("torch", "Standing torch", 0, {
  description: "A persistent warm light · floor or supported deck",
  itemId: "torch",
  terrain: true,
  health: 50,
  footprint: [
    [-0.12, -0.12],
    [0.12, -0.12],
    [0.12, 0.12],
    [-0.12, 0.12],
  ],
  collisions: [box([0.045, 0.6, 0.045], [0, 0.6, 0])],
});
define("loot-bag", "Lost belongings", 0, {
  description: "Recover your carried items",
  hidden: true,
  terrain: true,
  containerSlots: 40,
  health: 100,
  footprint: [
    [-0.3, -0.3],
    [0.3, -0.3],
    [0.3, 0.3],
    [-0.3, 0.3],
  ],
  collisions: [box([0.3, 0.25, 0.3], [0, 0.25, 0])],
});

export function syncStationBuildings(): void {
  buildingRegistry.removeStations();
  for (const s of stationRegistry.all()) {
    const id = s.id as BuildingType;
    buildingRegistry.registerStation({
      id,
      name: s.name,
      icon: s.model,
      description: "E opens station · fuel, queues, upgrades and repairs",
      health: 400,
      costs: [],
      itemId: s.itemId,
      containerSlots: s.inputSlots + 1 + s.outputSlots,
      refund: [{ itemId: s.itemId, quantity: 1 }],
      terrain: true,
      foundation: false,
      footprint: [
        [-1.1, -0.8],
        [1.1, -0.8],
        [1.1, 0.8],
        [-1.1, 0.8],
      ],
      sockets: [],
      connectors: [],
      collisions: s.colliders,
    });
  }
}

syncStationBuildings();

export function syncVehicleBuildings(): void {
for (const v of vehicleRegistry.all()) {
  buildingRegistry.removeVehicle(v.id);
  if (itemRegistry.get(v.id)?.placeable?.kind !== "vehicle") continue;
  buildingRegistry.register({
  id: v.id as BuildingType, vehicle: v.id, name: v.name, icon: "box", description: "B places vehicle · E boards · WASD drives · E exits", health: v.durability,
  costs: [], itemId: v.id, refund: [], terrain: true, foundation: false, category: "Structures",
  footprint: [[-v.collider.half[0],-v.collider.half[2]],[v.collider.half[0],-v.collider.half[2]],[v.collider.half[0],v.collider.half[2]],[-v.collider.half[0],v.collider.half[2]]], sockets: [], connectors: [], collisions: [{ half: [...v.collider.half], center: [0, v.type === "LAND" ? v.collider.half[1] : -0.05, 0] }],
});
}
}
syncVehicleBuildings();
