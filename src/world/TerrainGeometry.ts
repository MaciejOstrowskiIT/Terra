import { TerrainMorph } from "./TerrainMorph";
import { freezeWorldTransforms } from "./StaticWorldTransforms";
import { RiverSpringMeshes } from "./RiverSpringMeshes";
import { inlandWaterGeometry } from "./SurfaceMaterials";
import * as THREE from "three/webgpu";
import type { ChunkData } from "./types";
/** Visual-only downward skirts cover cracks between differently tessellated neighbors. Physics keeps the original buffers. */
export function terrainGeometry(
  data: ChunkData,
  size: number,
  skirts = true,
): THREE.BufferGeometry {
  if (!skirts) {
    const geometry = new THREE.BufferGeometry();
    for (const [name, array] of [
      ["position", data.positions],
      ["normal", data.normals],
      ["color", data.colors],
      ["biomeColor", data.biomeColors ?? data.colors],
    ] as const)
      geometry.setAttribute(name, new THREE.BufferAttribute(array.slice(), 3));
    geometry.setIndex(new THREE.BufferAttribute(data.indices.slice(), 1));
    geometry.computeBoundingSphere();
    return geometry;
  }
  const n =
      data.gridResolution ??
      Math.round(Math.sqrt(data.positions.length / 3)) - 1,
    base = data.positions.length / 3,
    border: number[] = [];
  for (let x = 0; x <= n; x++) border.push(x);
  for (let z = 1; z <= n; z++) border.push(z * (n + 1) + n);
  for (let x = n - 1; x >= 0; x--) border.push(n * (n + 1) + x);
  for (let z = n - 1; z > 0; z--) border.push(z * (n + 1));
  const positions = new Float32Array((base + border.length) * 3),
    normals = new Float32Array(positions.length),
    colors = new Float32Array(positions.length),
    biomeColors = new Float32Array(positions.length),
    indices = new Uint32Array(data.indices.length + border.length * 6);
  positions.set(data.positions);
  normals.set(data.normals);
  colors.set(data.colors);
  biomeColors.set(data.biomeColors ?? data.colors);
  indices.set(data.indices);
  for (let i = 0; i < border.length; i++) {
    const source = border[i] * 3,
      offset = (base + i) * 3;
    positions.set(data.positions.subarray(source, source + 3), offset);
    positions[offset + 1] -= Math.max(16, size * 0.25);
    normals.set(data.normals.subarray(source, source + 3), offset);
    colors.set(data.colors.subarray(source, source + 3), offset);
    biomeColors.set(
      (data.biomeColors ?? data.colors).subarray(source, source + 3),
      offset,
    );
    const next = (i + 1) % border.length;
    indices.set(
      [border[i], border[next], base + i, border[next], base + next, base + i],
      data.indices.length + i * 6,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute(
    "biomeColor",
    new THREE.BufferAttribute(biomeColors, 3),
  );
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}
export class DistantTerrainChunk {
  readonly morph: TerrainMorph;
  readonly mesh: THREE.Mesh;
  private geometry: THREE.BufferGeometry;
  private waterGeometry: THREE.BufferGeometry | null = null;
  private springMeshes: RiverSpringMeshes;
  constructor(
    readonly data: ChunkData,
    x: number,
    z: number,
    size: number,
    material: THREE.Material,
    waterMaterial?: THREE.Material,
  ) {
    this.geometry = terrainGeometry(data, size, false);
    this.morph = new TerrainMorph(this.geometry);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.position.set(x * size, 0, z * size);
    this.mesh.updateMatrix();
    this.mesh.matrixAutoUpdate = false;
    this.springMeshes = new RiverSpringMeshes(
      this.mesh,
      data.riverSprings ?? [],
      material,
      waterMaterial,
    );
    this.waterGeometry = inlandWaterGeometry(
      data.waterPositions,
      data.waterAttributes,
    );
    if (this.waterGeometry && waterMaterial)
      this.mesh.add(new THREE.Mesh(this.waterGeometry, waterMaterial));
    freezeWorldTransforms(this.mesh);
  }
  dispose(): void {
    this.springMeshes.dispose();
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.waterGeometry?.dispose();
  }
}
