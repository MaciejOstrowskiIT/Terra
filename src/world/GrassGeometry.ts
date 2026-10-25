import * as THREE from "three/webgpu";
export function grassBladeGeometry(): THREE.BufferGeometry {
  const vertices: number[] = [],
    indices: number[] = [],
    colors: number[] = [],
    detail: number[] = [];
  for (let blade = 0; blade < 7; blade++) {
    const angle = blade * 2.4,
      height = 0.42 + (blade % 4) * 0.12,
      width = 0.024 + (blade % 3) * 0.006;
    const x = Math.sin(angle) * 0.12,
      z = Math.cos(angle) * 0.12,
      start = vertices.length / 3;
    for (let segment = 0; segment < 3; segment++) {
      const t = segment / 3,
        bend = t * t * 0.23;
      for (const side of [-1, 1]) {
        vertices.push(
          x + Math.sin(angle) * bend + Math.cos(angle) * side * width * (1 - t),
          height * t,
          z + Math.cos(angle) * bend - Math.sin(angle) * side * width * (1 - t),
        );
        colors.push(0.8 + t * 0.2, 0.8 + t * 0.2, 0.8 + t * 0.2);
        detail.push(blade >= 3 ? 1 : 0);
      }
    }
    vertices.push(
      x + Math.sin(angle) * 0.23,
      height,
      z + Math.cos(angle) * 0.23,
    );
    colors.push(1, 1, 1);
    detail.push(blade >= 3 ? 1 : 0);
    indices.push(
      start,
      start + 2,
      start + 1,
      start + 1,
      start + 2,
      start + 3,
      start + 2,
      start + 4,
      start + 3,
      start + 3,
      start + 4,
      start + 5,
      start + 4,
      start + 6,
      start + 5,
    );
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute("grassDetail", new THREE.Float32BufferAttribute(detail, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
