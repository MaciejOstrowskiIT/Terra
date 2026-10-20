import { vegetationWeather } from "../weather/WeatherUniforms";
import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { TreeSpecies } from "./types";
export interface VegetationModel {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  color: THREE.Color;
}
export class VegetationModels {
  readonly material = new THREE.MeshStandardNodeMaterial({
    color: "#ffffff",
    roughness: 1,
    flatShading: true,
  });
  readonly trees: Record<
    TreeSpecies,
    { leaves: VegetationModel; trunk: VegetationModel }
  >;
  readonly decorations: Record<string, VegetationModel>;
  private geometries = new Set<THREE.BufferGeometry>();
  constructor() {
    vegetationWeather(this.material);
    const model = (g: THREE.BufferGeometry, c: string): VegetationModel => {
      this.geometries.add(g);
      return {
        geometry: g,
        material: this.material,
        color: new THREE.Color(c),
      };
    };
    const merge = (parts: THREE.BufferGeometry[]) => {
      const flatParts = parts.map((g) => {
          if (!g.index) return g;
          const flat = g.toNonIndexed();
          g.dispose();
          return flat;
        }),
        output = mergeGeometries(flatParts)!;
      flatParts.forEach((g) => g.dispose());
      return output;
    };
    const pine = merge([
        new THREE.ConeGeometry(3.2, 7, 7).translate(0, 7, 0),
        new THREE.ConeGeometry(2.4, 6, 7).translate(0, 10.3, 0),
      ]),
      oak = merge([
        new THREE.IcosahedronGeometry(3.7, 1)
          .scale(1, 1.2, 1)
          .translate(0, 8, 0),
        new THREE.IcosahedronGeometry(2.7, 0).translate(2.6, 6.8, 0.6),
        new THREE.IcosahedronGeometry(2.8, 0).translate(-2.4, 7.2, -0.8),
      ]),
      birch = merge([
        new THREE.IcosahedronGeometry(2.5, 1)
          .scale(0.8, 1.7, 0.8)
          .translate(0, 8, 0),
        new THREE.IcosahedronGeometry(1.8, 0).translate(1.5, 6, 0),
      ]),
      trunk = new THREE.CylinderGeometry(0.3, 0.58, 5, 6).translate(0, 2.45, 0);
    const dead = merge([
      new THREE.CylinderGeometry(0.1, 0.2, 3, 4)
        .rotateZ(-0.7)
        .translate(1, 6, 0),
      new THREE.CylinderGeometry(0.07, 0.18, 3, 4)
        .rotateZ(0.8)
        .translate(-1, 5.8, 0),
      new THREE.CylinderGeometry(0.08, 0.2, 3.7, 4).translate(0, 6.7, 0),
    ]);
    this.trees = {
      pine: { leaves: model(pine, "#355647"), trunk: model(trunk, "#6d5139") },
      oak: { leaves: model(oak, "#587247"), trunk: model(trunk, "#75583e") },
      birch: {
        leaves: model(birch, "#8b9a54"),
        trunk: model(trunk, "#d9d9bc"),
      },
      autumn: { leaves: model(oak, "#bd773e"), trunk: model(trunk, "#73513c") },
      dead: { leaves: model(dead, "#857765"), trunk: model(trunk, "#7b6a55") },
      "snow-pine": {
        leaves: model(pine, "#becdbd"),
        trunk: model(trunk, "#756c5c"),
      },
    };
    const grassParts: THREE.BufferGeometry[] = [],
      reeds: THREE.BufferGeometry[] = [],
      flowers: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4,
        x = Math.sin(a) * 0.3,
        z = Math.cos(a) * 0.3;
      grassParts.push(
        new THREE.ConeGeometry(0.12, 0.7 + (i % 3) * 0.16, 3)
          .rotateZ(Math.sin(a) * 0.22)
          .translate(x, 0.35, z),
      );
      reeds.push(
        new THREE.CylinderGeometry(
          0.025,
          0.035,
          1.7 + (i % 2) * 0.3,
          4,
        ).translate(x, 0.85, z),
      );
      reeds.push(
        new THREE.CylinderGeometry(0.07, 0.07, 0.35, 4).translate(x, 1.6, z),
      );
      flowers.push(
        new THREE.CylinderGeometry(0.018, 0.02, 0.65, 3).translate(x, 0.3, z),
        new THREE.IcosahedronGeometry(0.16, 0)
          .scale(1, 0.35, 1)
          .translate(x, 0.66, z),
      );
    }
    this.decorations = {
      grass: model(merge(grassParts), "#8e9c62"),
      reed: model(merge(reeds), "#99945c"),
      flower: model(merge(flowers), "#e0c58b"),
      shrub: model(
        new THREE.IcosahedronGeometry(0.8, 0)
          .scale(1, 0.65, 1)
          .translate(0, 0.35, 0),
        "#71805a",
      ),
      log: model(
        new THREE.CylinderGeometry(0.4, 0.5, 5, 6)
          .rotateZ(Math.PI / 2)
          .translate(0, 0.45, 0),
        "#7d6950",
      ),
    };
  }
  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
  }
}
