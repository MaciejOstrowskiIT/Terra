import * as THREE from "three/webgpu";
import type { Vec3 } from "../building/BuildingRegistry";
import type { StationModel } from "./StationRegistry";
type Add = (
  geometry: THREE.BufferGeometry,
  position?: Vec3,
  rotation?: Vec3,
  color?: string,
) => void;
export function stationGeometry(model: StationModel, add: Add): void {
  const box = (s: Vec3, p: Vec3, c = "#785735", r: Vec3 = [0, 0, 0]) =>
    add(new THREE.BoxGeometry(...s), p, r, c);
  const anvil = (x = 0, z = 0) => {
    box([0.38, 0.7, 0.4], [x, 0.35, z], "#3a4145");
    box([0.75, 0.2, 0.48], [x, 0.78, z], "#6e797d");
    add(
      new THREE.ConeGeometry(0.23, 0.55, 4),
      [x + 0.55, 0.78, z],
      [0, 0, -Math.PI / 2],
      "#768187",
    );
    box([0.9, 0.12, 0.65], [x, 0.08, z], "#41474b");
  };
  if (model === "workbench" || model === "repair") {
    for (let i = 0; i < 7; i++)
      box(
        [2.25, 0.14, 0.16],
        [0, 1.22, -0.51 + i * 0.17],
        i % 2 ? "#a78352" : "#8e6b42",
      );
    for (const x of [-0.94, 0.94])
      for (const z of [-0.43, 0.43])
        box([0.16, 1.18, 0.16], [x, 0.59, z], "#61452c");
    for (const z of [-0.42, 0.42]) box([2, 0.14, 0.13], [0, 0.3, z], "#5c422d");
    box([2, 0.08, 0.8], [0, 0.37, 0]);
    box([0.09, 0.07, 0.65], [-0.5, 1.33, 0], "#a68454", [0, 0.4, 0]);
    box([0.3, 0.17, 0.18], [-0.62, 1.43, -0.24], "#727c7b");
    box([0.7, 0.035, 0.25], [0.36, 1.32, 0], "#9baba7", [0, -0.3, 0]);
    for (let i = 0; i < 6; i++)
      add(
        new THREE.ConeGeometry(0.035, 0.06, 3),
        [0.1 + i * 0.1, 1.33, 0.18],
        [Math.PI / 2, 0, 0],
        "#535d60",
      );
    add(
      new THREE.TorusGeometry(0.18, 0.045, 4, 12),
      [0.7, 0.48, 0],
      [Math.PI / 2, 0, 0],
      "#b6a177",
    );
    if (model === "repair") {
      for (const x of [-1, 1]) box([0.1, 1.2, 0.1], [x, 1.75, -0.52]);
      box([2.2, 0.15, 0.12], [0, 2.1, -0.52]);
      for (let i = 0; i < 5; i++) {
        box([0.06, 0.42, 0.06], [-0.7 + i * 0.35, 1.8, -0.48], "#b18d53");
        box([0.2, 0.13, 0.09], [-0.7 + i * 0.35, 1.99, -0.48], "#7c8988");
      }
    }
  } else if (model === "forge") {
    box([1.5, 0.65, 1.35], [0, 0.33, 0], "#65685e");
    add(
      new THREE.CylinderGeometry(0.73, 0.6, 0.2, 10),
      [0, 0.77, 0],
      [0, 0, 0],
      "#414848",
    );
    for (let i = 0; i < 9; i++)
      add(
        new THREE.IcosahedronGeometry(0.16, 0),
        [Math.sin(i * 2.4) * 0.4, 0.91, Math.cos(i * 2.4) * 0.4],
        [0, i, 0],
        i % 2 ? "#dc6928" : "#efad46",
      );
    anvil(0.85, -0.2);
    box([0.14, 0.5, 0.14], [-0.6, 1.1, 0.15], "#766d56", [0, 0, 0.4]);
    box([0.45, 0.18, 0.2], [-0.7, 1.35, 0.15], "#7f8989");
  } else {
    add(
      new THREE.CylinderGeometry(0.9, 1, 0.16, 12),
      [0, 0.08, 0],
      [0, 0, 0],
      "#61665e",
    );
    if (model === "furnace") {
      for (let row = 0; row < 5; row++)
        for (let i = 0; i < 12; i++) {
          const a = ((i + (row % 2) * 0.5) * Math.PI) / 6;
          if (row < 3 && Math.cos(a) > 0.65) continue;
          box(
            [0.42, 0.29, 0.25],
            [Math.sin(a) * 0.75, 0.27 + row * 0.3, Math.cos(a) * 0.75],
            (i + row) % 3 ? "#77796d" : "#949487",
            [0, a, 0],
          );
        }
      add(
        new THREE.ConeGeometry(0.87, 0.5, 12),
        [0, 1.86, 0],
        [0, 0, 0],
        "#5e665e",
      );
      add(
        new THREE.CylinderGeometry(0.24, 0.31, 0.7, 8),
        [0, 2.25, 0],
        [0, 0, 0],
        "#74776b",
      );
    } else {
      add(
        new THREE.ConeGeometry(0.95, 1.6, 10),
        [0, 0.9, 0],
        [0, 0, 0],
        "#646555",
      );
      box([0.6, 0.55, 0.08], [0, 0.4, 0.82], "#252b26");
      add(
        new THREE.CylinderGeometry(0.18, 0.25, 0.6, 7),
        [0, 1.9, 0],
        [0, 0, 0],
        "#72735f",
      );
      for (let i = 0; i < 4; i++)
        add(
          new THREE.CylinderGeometry(0.09, 0.1, 1, 5),
          [1.04, 0.14 + i * 0.16, 0],
          [Math.PI / 2, 0, 0],
          "#82603e",
        );
    }
    box([0.5, 0.1, 0.4], [0, 0.19, 0.57], "#e39835");
    box([0.5, 0.25, 0.06], [0, 0.46, 0.45], "#242924");
  }
}
