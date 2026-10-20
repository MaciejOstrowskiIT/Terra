import * as THREE from "three/webgpu";
import { lights, attribute, uniform } from "three/tsl";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { CaveData } from "./CaveTypes";
export interface CaveLightSource {
  position: readonly number[];
  color: string;
  intensity: number;
  range: number;
  station?: boolean;
}
/** Fixed light-node graph: changing sources/limit never recompiles cave materials. */
export class UndergroundLightingManager {
  readonly pool = Array.from(
    { length: 8 },
    () => new THREE.PointLight("#ffb65b", 0, 18, 1.5),
  );
  readonly daylight = uniform(0.5);
  readonly node;
  limit = 6;
  private flameGeometry = new THREE.IcosahedronGeometry(0.13, 0);
  private flameMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ffba54" });
  private flames = new THREE.InstancedMesh(
    this.flameGeometry,
    this.flameMaterial,
    1024,
  );
  private dummy = new THREE.Object3D();
  constructor(private scene: THREE.Scene) {
    this.node = lights([
      ...this.pool,
      new THREE.AmbientLight("#9badba", 0.035),
    ]);
    scene.add(...this.pool, this.flames);
    this.flames.count = 0;
    this.flames.frustumCulled = false;
  }
  material(
    color = "#ffffff",
    emissive = false,
  ): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({
      color,
      roughness: 0.92,
      flatShading: false,
    });
    m.lightsNode = this.node;
    if (emissive) {
      m.emissive.set(color);
      m.emissiveIntensity = 0.35;
    }
    return m;
  }
  caveMaterial(): THREE.MeshStandardNodeMaterial {
    const m = this.material();
    m.flatShading = true;
    m.colorNode = attribute("color", "vec3");
    m.emissiveNode = attribute("color", "vec3")
      .mul(attribute("entryGlow", "float"))
      .mul(this.daylight);
    return m;
  }
  update(
    camera: THREE.Camera,
    store: WorldMutationStore,
    regions: Iterable<{ data: CaveData }>,
    hour: number,
    time: number,
    enabled: boolean,
  ): void {
    this.daylight.value =
      Math.max(0.025, Math.sin(((hour - 6) / 24) * Math.PI * 2)) * 0.7;
    const sources: CaveLightSource[] = [],
      p = camera.position,
      torch = store.inventory.get(30 + store.selectedSlot)?.itemId === "torch";
    let count = 0;
    if (torch && enabled)
      sources.push({
        position: [p.x + 0.25, p.y - 0.2, p.z - 0.15],
        color: "#ffb45b",
        intensity: 17,
        range: 22,
      });
    for (const piece of store.buildings.nearby(p.x, p.z, 50)) {
      if (
        Math.hypot(
          piece.position[0] - p.x,
          piece.position[1] - p.y,
          piece.position[2] - p.z,
        ) > 36
      )
        continue;
      const station = store.stations.view(piece.id);
      if (
        station &&
        station.jobs.length &&
        station.status === "Processing" &&
        (station.definition.fuels.length ||
          station.definition.model === "forge")
      ) {
        sources.push({
          position: [
            piece.position[0],
            piece.position[1] + 1,
            piece.position[2],
          ],
          color: "#ff9c44",
          intensity: 9,
          range: 13,
          station: true,
        });
      }
      if (piece.type === "torch" || (piece.type === "campfire" && piece.lit)) {
        const pos = [
          piece.position[0],
          piece.position[1] + (piece.type === "torch" ? 1.25 : 0.7),
          piece.position[2],
        ];
        sources.push({
          position: pos,
          color: "#ffad4a",
          intensity: piece.type === "torch" ? 13 : 18,
          range: 18,
        });
        if (piece.type === "torch" && count < 128) {
          this.dummy.position.set(...(pos as [number, number, number]));
          this.dummy.rotation.set(0, time * 0.5 + count, 0);
          this.dummy.scale.set(
            0.8,
            1.3 + Math.sin(time * 9 + count) * 0.2,
            0.8,
          );
          this.dummy.updateMatrix();
          this.flames.setMatrixAt(count++, this.dummy.matrix);
        }
      }
    }
    for (const region of regions) {
      for (const n of region.data.mine)
        if (
          n.kind === "lantern" &&
          Math.hypot(
            n.position[0] - p.x,
            n.position[1] - p.y,
            n.position[2] - p.z,
          ) < 35
        )
          sources.push({
            position: n.position,
            color: "#e8b66f",
            intensity: 5,
            range: 13,
          });
      for (const d of region.data.decorations)
        if (
          (d.kind === "crystal" || d.kind === "mushroom") &&
          Math.hypot(
            d.position[0] - p.x,
            d.position[1] - p.y,
            d.position[2] - p.z,
          ) < 28
        )
          sources.push({
            position: d.position,
            color: d.kind === "crystal" ? "#64cddd" : "#79aa83",
            intensity: d.kind === "crystal" ? 2.7 : 0.45,
            range: 8,
          });
    }
    sources.sort(
      (a, b) =>
        Math.hypot(
          a.position[0] - p.x,
          a.position[1] - p.y,
          a.position[2] - p.z,
        ) -
        Math.hypot(
          b.position[0] - p.x,
          b.position[1] - p.y,
          b.position[2] - p.z,
        ),
    );
    store.stations.metrics.lights = sources
      .slice(0, this.limit)
      .filter((s) => s.station).length;
    this.pool.forEach((light, i) => {
      const source = i < this.limit && enabled ? sources[i] : undefined;
      light.intensity = source
        ? source.intensity * (0.96 + 0.04 * Math.sin(time * 7 + i))
        : 0;
      if (source) {
        light.position.set(
          source.position[0],
          source.position[1],
          source.position[2],
        );
        light.color.set(source.color);
        light.distance = source.range;
      }
    });
    this.flames.count = enabled ? count : 0;
    if (count) this.flames.instanceMatrix.needsUpdate = true;
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
  ): Promise<void> {
    this.flames.count = 1;
    try {
      await renderer.compileAsync(this.flames, camera, scene);
    } finally {
      this.flames.count = 0;
    }
  }
  dispose(): void {
    for (const l of this.pool) l.removeFromParent();
    this.flames.removeFromParent();
    this.flames.dispose();
    this.flameGeometry.dispose();
    this.flameMaterial.dispose();
  }
}
