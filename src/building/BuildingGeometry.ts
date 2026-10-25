import { vehicleGeometry } from "../vehicles/VehicleModels";
import { vehicleRegistry } from "../vehicles/VehicleRegistry";
import { stationRegistry } from "../crafting/StationRegistry";
import { stationGeometry } from "../crafting/StationGeometry";
import { weatherSurface } from "../weather/WeatherUniforms";
import { attribute } from "three/tsl";
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  buildingRegistry,
  triangleFootprint,
  squareFootprint,
  type BuildingType,
  type Vec3,
} from "./BuildingRegistry";
/** One merged, colored geometry per definition. Planks never become draw calls. */
export class BuildingGeometry {
  private cache = new Map<BuildingType, THREE.BufferGeometry>();
  readonly material = new THREE.MeshStandardNodeMaterial({
    vertexColors: true,
    roughness: 0.95,
    flatShading: true,
  });
  constructor() {
    this.material.vertexColors = false;
    weatherSurface(this.material, attribute("color", "vec3"));
    for (const d of buildingRegistry.all())
      this.cache.set(d.id, this.create(d.id));
  }
  get(type: BuildingType): THREE.BufferGeometry {
    return this.cache.get(type)!;
  }
  private create(id: BuildingType): THREE.BufferGeometry {
    const definition = buildingRegistry.get(id)!,
      type = definition.model ?? id;
    if (definition.vehicle) return vehicleGeometry(vehicleRegistry.get(definition.vehicle)!.model);
    const parts: THREE.BufferGeometry[] = [],
      dummy = new THREE.Object3D(),
      color = new THREE.Color();
    let index = 0;
    const add = (
      geometry: THREE.BufferGeometry,
      position: Vec3 = [0, 0, 0],
      rotation: Vec3 = [0, 0, 0],
      paint = "#94724b",
    ) => {
      const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      geometry.dispose();
      g.deleteAttribute("uv");
      dummy.position.set(...position);
      dummy.rotation.set(...rotation);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      g.applyMatrix4(dummy.matrix);
      color.set(paint).multiplyScalar(0.88 + (index++ % 7) * 0.035);
      const colors = new Float32Array(g.getAttribute("position").count * 3);
      for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
      g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      parts.push(g);
    };
    const box = (
      size: Vec3,
      position: Vec3,
      rotation: Vec3 = [0, 0, 0],
      paint = "#94724b",
    ) => add(new THREE.BoxGeometry(...size), position, rotation, paint);
    const beam = (a: Vec3, b: Vec3, width = 0.16) => {
      const start = new THREE.Vector3(...a),
        end = new THREE.Vector3(...b),
        mid = start.clone().add(end).multiplyScalar(0.5),
        direction = end.sub(start);
      const q = new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        direction.clone().normalize(),
      );
      const e = new THREE.Euler().setFromQuaternion(q);
      box(
        [width, direction.length(), width],
        mid.toArray() as Vec3,
        [e.x, e.y, e.z],
        "#5d4833",
      );
    };
    const deck = (foundation: boolean) => {
      for (let i = 0; i < 12; i++)
        box([0.238, 0.1, 2.98], [-1.375 + i * 0.25, -0.05, 0]);
      for (const z of [-1.4, 1.4])
        box([3, 0.16, 0.18], [0, -0.16, z], [0, 0, 0], "#5f4a34");
      for (const x of [-1.4, 1.4])
        box([0.18, 0.16, 2.8], [x, -0.16, 0], [0, 0, 0], "#6b5037");
      if (foundation) {
        for (const x of [-1.36, 1.36])
          for (const z of [-1.36, 1.36])
            box([0.22, 0.78, 0.22], [x, -0.49, z], [0, 0, 0], "#634c35");
        for (const z of [-1.38, 1.38])
          box([2.8, 0.18, 0.18], [0, -0.62, z], [0, 0, 0], "#715238");
      }
    };
    const station = stationRegistry.get(id);
    if (station) stationGeometry(station.model, add);
    if (definition.opening) {
      for (const part of definition.collisions) {
        const [x, , z] = part.center,
          [w, , d] = part.half,
          n = Math.max(1, Math.ceil((w * 2) / 0.25)),
          step = (w * 2) / n;
        for (let i = 0; i < n; i++)
          box([step - 0.012, 0.1, d * 2], [x - w + (i + 0.5) * step, -0.05, z]);
        box(
          [w * 2, 0.14, Math.min(0.14, d * 2)],
          [x, -0.17, z],
          [0, 0, 0],
          "#5d4833",
        );
      }
    }
    if (type === "hatch") {
      const part = definition.collisions[0],
        w = part.half[0] * 2,
        d = part.half[2] * 2,
        [x, y, z] = part.center;
      for (let i = 0; i < 6; i++)
        box([w / 6 - 0.012, 0.1, d], [x - w / 2 + ((i + 0.5) * w) / 6, y, z]);
      for (const px of [-w * 0.32, w * 0.32])
        box(
          [0.09, 0.025, d * 0.85],
          [x + px, y + 0.062, z],
          [0, 0, 0],
          "#48534c",
        );
      for (const px of [-w * 0.32, w * 0.32])
        box([0.13, 0.045, 0.16], [x + px, 0.01, -0.08], [0, 0, 0], "#798079");
      box([0.26, 0.04, 0.045], [x, 0.055, z - d * 0.3], [0, 0, 0], "#353e38");
    }
    if (type === "ladder") {
      const c = definition.climb!,
        height = c.height - 0.15,
        w = c.width;
      const at = (x: number, y: number, z: number): Vec3 => [
        x + c.offset[0],
        y + c.offset[1],
        z + c.offset[2],
      ];
      for (const x of [-w / 2 - 0.05, w / 2 + 0.05])
        box(
          [0.09, height, 0.09],
          at(x, height / 2, 0.55),
          [0, 0, 0],
          "#795538",
        );
      for (let y = 0.22; y < height; y += 0.27) {
        box([w, 0.065, 0.1], at(0, y, 0.55), [0, 0, 0], "#b08a59");
        for (const x of [-w / 2, w / 2])
          box([0.035, 0.04, 0.012], at(x, y, 0.61), [0, 0, 0], "#526057");
      }
    }
    if (type === "torch") {
      add(new THREE.CylinderGeometry(0.035, 0.065, 1.1, 6), [0, 0.55, 0]);
      add(
        new THREE.IcosahedronGeometry(0.14, 0),
        [0, 1.15, 0],
        [0, 0, 0],
        "#eb9f43",
      );
    }
    if (!definition.opening && (type === "foundation" || type === "floor"))
      deck(type === "foundation");
    if (type === "triangle-foundation" || type === "triangle-floor") {
      const h = Math.sqrt(3) * 1.5;
      for (let i = 0; i < 12; i++) {
        const z0 = -h / 3 + (i * h) / 12 + 0.006,
          z1 = -h / 3 + ((i + 1) * h) / 12 - 0.006,
          w0 = 1.5 * (1 - (z0 + h / 3) / h),
          w1 = 1.5 * (1 - (z1 + h / 3) / h);
        const shape = new THREE.Shape();
        shape.moveTo(-w0, z0);
        shape.lineTo(w0, z0);
        shape.lineTo(w1, z1);
        shape.lineTo(-w1, z1);
        shape.closePath();
        const g = new THREE.ExtrudeGeometry(shape, {
          depth: 0.1,
          bevelEnabled: false,
        });
        g.rotateX(Math.PI / 2);
        add(g);
      }
      for (let i = 0; i < 3; i++) {
        const a = triangleFootprint[i],
          b = triangleFootprint[(i + 1) % 3];
        beam([a[0], -0.18, a[1]], [b[0], -0.18, b[1]], 0.19);
        box(
          [0.22, type === "triangle-floor" ? 0.12 : 0.78, 0.22],
          [a[0] * 0.91, type === "triangle-floor" ? -0.16 : -0.49, a[1] * 0.91],
          [0, 0, 0],
          "#634c35",
        );
      }
    }
    if (type === "wall") {
      for (let i = 0; i < 12; i++)
        box([0.235, 2.98, 0.11], [-1.375 + i * 0.25, 1.5, 0]);
      for (const y of [0.15, 1.45, 2.85])
        box([3, 0.14, 0.16], [0, y, 0.015], [0, 0, 0], "#604b35");
      for (const x of [-1.42, 1.42])
        box([0.15, 3, 0.16], [x, 1.5, 0.01], [0, 0, 0], "#6a5036");
      beam([-1.3, 0.25, -0.075], [1.3, 2.75, -0.075], 0.1);
    }
    if (type === "doorway") {
      for (const side of [-1, 1])
        for (let i = 0; i < 3; i++)
          box([0.225, 2.95, 0.12], [side * (0.92 + i * 0.225), 1.5, 0]);
      for (const x of [-0.86, 0.86, -1.43, 1.43])
        box([0.12, 3, 0.19], [x, 1.5, 0], [0, 0, 0], "#654d34");
      box([3, 0.38, 0.23], [0, 2.8, 0], [0, 0, 0], "#694f36");
    }
    if (type === "door") {
      for (let i = 0; i < 7; i++)
        box([0.214, 2.53, 0.1], [0.115 + i * 0.222, 1.28, 0]);
      for (const y of [0.25, 2.3])
        box([1.55, 0.13, 0.15], [0.78, y, 0], [0, 0, 0], "#5e4934");
      beam([0.13, 0.38, -0.07], [1.42, 2.18, -0.07], 0.1);
      for (const y of [0.35, 2.2])
        box([0.22, 0.09, 0.19], [0.08, y, 0], [0, 0, 0], "#40473d");
      add(
        new THREE.TorusGeometry(0.07, 0.015, 4, 10),
        [1.32, 1.28, 0.1],
        [0, 0, 0],
        "#444a3d",
      );
    }
    if (type === "roof") {
      for (let edge = 0; edge < 4; edge++) {
        const a = squareFootprint[edge],
          b = squareFootprint[(edge + 1) % 4];
        for (let i = 0; i < 12; i++) {
          const t0 = (i + 0.015) / 12,
            t1 = (i + 0.985) / 12,
            p0: Vec3 = [
              a[0] + (b[0] - a[0]) * t0,
              0,
              a[1] + (b[1] - a[1]) * t0,
            ],
            p1: Vec3 = [
              a[0] + (b[0] - a[0]) * t1,
              0,
              a[1] + (b[1] - a[1]) * t1,
            ],
            peak: Vec3 = [0, 0.85, 0];
          const g = new THREE.BufferGeometry(),
            points = [
              ...p0,
              ...p1,
              ...peak,
              p0[0],
              -0.08,
              p0[2],
              p1[0],
              -0.08,
              p1[2],
              0,
              0.77,
              0,
            ];
          g.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(points, 3),
          );
          g.setIndex([
            0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3,
            5,
          ]);
          g.computeVertexNormals();
          add(g, [0, 0, 0], [0, 0, 0], "#80603f");
        }
        beam([a[0], -0.04, a[1]], [b[0], -0.04, b[1]], 0.14);
        beam([a[0], 0, a[1]], [0, 0.85, 0], 0.1);
      }
    }
    if (type === "stairs") {
      for (let i = 0; i < 12; i++) {
        box([1.42, 0.18, 0.245], [0, (i + 1) * 0.25 - 0.09, 1.375 - i * 0.25]);
        box(
          [1.46, 0.035, 0.045],
          [0, (i + 1) * 0.25 - 0.015, 1.49 - i * 0.25],
          [0, 0, 0],
          "#b29365",
        );
      }
      for (const x of [-0.62, 0.62])
        beam([x, -0.15, 1.5], [x, 2.85, -1.5], 0.14);
    }
    if (type === "pillar") {
      box([0.22, 3, 0.22], [0, 1.5, 0], [0, 0, 0], "#7d5c3c");
      for (const y of [0.15, 1.5, 2.85])
        box([0.28, 0.13, 0.28], [0, y, 0], [0, 0, 0], "#5e4932");
    }
    if (type === "storage-box") {
      for (let i = 0; i < 6; i++) {
        for (const z of [-0.38, 0.38])
          box([0.19, 0.72, 0.08], [-0.5 + i * 0.2, 0.39, z]);
        box(
          [0.195, 0.1, 0.82],
          [-0.5 + i * 0.2, 0.81, 0],
          [0, 0, 0],
          "#a28052",
        );
      }
      for (const x of [-0.58, 0.58]) box([0.08, 0.75, 0.8], [x, 0.39, 0]);
      for (const x of [-0.4, 0.4]) {
        box([0.055, 0.86, 0.86], [x, 0.43, 0], [0, 0, 0], "#495044");
      }
      box([0.22, 0.14, 0.06], [0, 0.57, 0.45], [0, 0, 0], "#3e473b");
    }
    if (type === "campfire") {
      for (let i = 0; i < 9; i++) {
        const a = (i * Math.PI * 2) / 9;
        add(
          new THREE.IcosahedronGeometry(0.17, 0),
          [Math.sin(a) * 0.43, 0.14, Math.cos(a) * 0.43],
          [i * 0.2, a, 0],
          "#777969",
        );
      }
      for (let i = 0; i < 3; i++)
        add(
          new THREE.CylinderGeometry(0.08, 0.1, 0.78, 6),
          [0, 0.13 + i * 0.03, 0],
          [0, (i * Math.PI) / 3, Math.PI / 2],
          "#624931",
        );
      add(
        new THREE.IcosahedronGeometry(0.22, 0),
        [0, 0.14, 0],
        [0, 0, 0],
        "#352d23",
      );
    }
    if (type === "sleeping-bag") {
      box([0.9, 0.14, 1.95], [0, 0.07, 0], [0, 0, 0], "#687856");
      box([0.75, 0.12, 0.37], [0, 0.19, -0.72], [0, 0, 0], "#bcaf8a");
      for (const z of [-0.4, 0, 0.4, 0.8])
        box([0.92, 0.018, 0.025], [0, 0.15, z], [0, 0, 0], "#8d9a6a");
    }
    if (type === "loot-bag") {
      add(
        new THREE.IcosahedronGeometry(0.38, 1),
        [0, 0.27, 0],
        [0, 0, 0],
        "#b79961",
      );
      box([0.08, 0.55, 0.5], [0, 0.27, 0], [0, 0, 0], "#63533b");
    }
    const result = mergeGeometries(parts, false)!;
    parts.forEach((g) => g.dispose());
    result.computeBoundingSphere();
    return result;
  }
  dispose(): void {
    for (const g of this.cache.values()) g.dispose();
    this.cache.clear();
    this.material.dispose();
  }
}
