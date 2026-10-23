import * as THREE from "three/webgpu";
/** One reusable 15-triangle crown + trunk, with no textures or transparency. */
export function forestGeometry(): THREE.BufferGeometry {
  const vertices: number[] = [],
    colors: number[] = [];
  const add = (points: number[][], wood = false) => {
    for (const p of points) {
      vertices.push(...p);
      colors.push(...(wood ? [0.65, 0.55, 0.4] : [1, 1, 1]));
    }
  };
  for (let side = 0; side < 6; side++) {
    const a = (side * Math.PI) / 3,
      b = a + Math.PI / 3,
      p = [Math.sin(a), 0.52, Math.cos(a)],
      q = [Math.sin(b), 0.52, Math.cos(b)];
    add([[0, 1, 0], p, q]);
    add([[0, 0.23, 0], q, p]);
  }
  for (let side = 0; side < 3; side++) {
    const a = (side * Math.PI * 2) / 3,
      b = a + (Math.PI * 2) / 3;
    add(
      [
        [0, 0.65, 0],
        [Math.sin(a) * 0.1, 0, Math.cos(a) * 0.1],
        [Math.sin(b) * 0.1, 0, Math.cos(b) * 0.1],
      ],
      true,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(vertices, 3),
  );
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
