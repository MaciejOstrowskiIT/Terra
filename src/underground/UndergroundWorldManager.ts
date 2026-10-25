import { isBlankSeed } from "../world/SandboxSeed";
import { uiBindings } from "../ui/react/bridge/UIBindings";
import { inlandWaterMaterial } from "../world/SurfaceMaterials";
import { addToDraft } from "../inventory/InventoryService";
import * as THREE from "three/webgpu";
import type GUI from "lil-gui";
import type { World } from "../world/World";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { TerrainPhysicsManager } from "../physics/TerrainPhysicsManager";
import type { AnimalAudio } from "../wildlife/AnimalAudio";
import type { BuildingPlacement } from "../building/BuildingTypes";
import type { Environment } from "../survival/SurvivalService";
import type { ChunkData, WorldConfig, Detail } from "../world/types";
import type { Vec3 } from "../building/BuildingRegistry";
import { CAVE_REGION_SIZE, type CaveNetwork, type CaveData } from "./CaveTypes";
import { generateCaveNetwork } from "./CaveNetworkGenerator";
import { CaveField, entranceContains } from "./CaveField";
import { rebuildEntranceSurface } from "./CaveSurface";
import { terrainGeometry } from "../world/TerrainGeometry";
import {
  entranceInfluence,
  entranceWorld,
  entranceDistance,
  entranceSurfaceHeight,
} from "./CaveEntrance";
import { CaveRegion, type CaveAssets } from "./CaveRegion";
import {
  caveSkirtCuts,
  cutCaveSkirts,
  resetCaveSkirts,
  type CaveSkirtCut,
} from "./CaveSkirts";
import { UndergroundChunkManager } from "./UndergroundChunkManager";
import { UndergroundLightingManager } from "./UndergroundLightingManager";
import { CaveAtmosphere } from "./CaveAtmosphere";
import { entranceBlocksDetail, entranceGrass } from "./EntranceAppearance";
import { caveBiome, caveTemperatures } from "./CaveBiomeManager";
export function applyUndergroundConfig(
  config: WorldConfig,
  store: WorldMutationStore,
): void {
  config.caveVersion = isBlankSeed(config.seed) ? 0 : store.underground.version;
  config.caveBlockedRegions = [...store.underground.blockedRegions];
  config.caveEntranceVersion = 2;
  config.caveLegacyEntranceRegions = [
    ...(store.underground.legacyEntranceRegions ?? []),
  ];
}
export class UndergroundWorldManager {
  readonly regions = new Map<string, CaveRegion>();
  readonly streaming: UndergroundChunkManager;
  readonly lighting: UndergroundLightingManager;
  readonly atmosphere: CaveAtmosphere;
  readonly assets: CaveAssets;
  private plans = new Map<string, CaveNetwork | null>();
  private fields = new Map<string, CaveField>();
  private center = "";
  private pendingPlans: { x: number; z: number }[] = [];
  private elapsed = 1;
  private debugRevision = 0;
  private drawnRevision = -1;
  private graph = new THREE.Group();
  private debugGeometries: THREE.BufferGeometry[] = [];
  private debugMaterial = new THREE.LineBasicNodeMaterial({
    color: "#69e8dc",
    depthTest: false,
  });
  private markerMaterial = new THREE.MeshBasicNodeMaterial({
    color: "#efcf75",
    depthTest: false,
  });
  private markerGeometry = new THREE.ConeGeometry(0.6, 3, 5);
  private revision = "";
  private stateReference: unknown;
  private hudElapsed = 0;

  readonly diagnostics = {
    active: 0,
    queued: 0,
    generationMs: 0,
    memoryMiB: 0,
    biome: "Surface",
    region: "—",
    status: "Ready",
  };
  private skirtCuts: CaveSkirtCut[] = [];
  options = {
    visible: true,
    wireframe: false,
    graph: false,
    boundaries: false,
    entrances: false,
    oreMarkers: false,
    biomes: false,
  };
  onTeleport: (position: Vec3, lookAt: Vec3) => void = () => {};
  onMessage: (text: string) => void = () => {};
  constructor(
    private world: World,
    private physics: PhysicsWorld,
    private terrainPhysics: TerrainPhysicsManager,
    private store: WorldMutationStore,
    audio: AnimalAudio,
  ) {
    this.lighting = new UndergroundLightingManager(world.scene);
    this.atmosphere = new CaveAtmosphere(world.scene, audio);
    this.assets = {
      rock: this.lighting.caveMaterial(),
      water: inlandWaterMaterial(),
      ore: this.lighting.material(),
      surfaceRock: new THREE.MeshStandardNodeMaterial({
        roughness: 1,
        flatShading: true,
      }),
      wood: this.lighting.material(),
      glow: this.lighting.material("#83d7d7", true),
      cone: new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0),
      crystal: new THREE.OctahedronGeometry(0.75, 0).translate(0, 0.4, 0),
      box: new THREE.BoxGeometry(1, 1, 1),
      stone: new THREE.IcosahedronGeometry(0.9, 0),
    };
    this.assets.water.lightsNode = this.lighting.node;
    this.streaming = new UndergroundChunkManager(() => world.config);
    this.streaming.onReady = (d) => this.attach(d);
    world.scene.add(this.graph);
    this.graph.visible = false;
    world.chunks.prepareData = (d, cx, cz) => this.prepare(d, cx, cz);
    world.chunks.prepareDetails = (details, cx, cz) =>
      this.prepareDetails(details, cx, cz);
    world.chunks.prepareGeometry = (geometry, data, x, z) =>
      cutCaveSkirts(
        geometry,
        data.indices,
        x,
        z,
        this.world.config.chunkSize,
        this.skirtCuts,
      );
    terrainPhysics.externalResource = (handle) => {
      for (const r of this.regions.values())
        for (const [id, c] of r.oreColliders)
          if (c.handle === handle) return id;
    };
    terrainPhysics.removeExternalResource = (id) => {
      for (const r of this.regions.values()) r.hideResource(id);
    };
  }
  reset(): void {
    this.streaming.reset();
    for (const r of this.regions.values()) r.dispose();
    this.regions.clear();
    this.refreshSurface();
    this.plans.clear();
    this.fields.clear();
    this.center = "";
    this.pendingPlans = [];
    this.stateReference = this.store.underground;
    this.revision = `${this.store.seed}:${this.store.generation.version}`;
    this.debugRevision++;
    this.refreshSurface();
  }
  private prepare(data: ChunkData, x: number, z: number): void {
    rebuildEntranceSurface(
      data,
      x,
      z,
      this.world.config.chunkSize,
      [...this.regions.values()].flatMap((r) => r.data.network.entrances),
      (px, pz) => this.world.generator.height(px, pz),
    );
  }
  private refreshSurface(): void {
    const entries = [...this.regions.values()].flatMap(
        (r) => r.data.network.entrances,
      ),
      size = this.world.config.chunkSize;
    this.skirtCuts = caveSkirtCuts(
      [...this.regions.values()].map((r) => r.data.network),
    );
    const changed = new Set<string>();
    let visualChanged = false;
    const refresh = (
      data: ChunkData,
      geometry: THREE.BufferGeometry,
      x: number,
      z: number,
      morph: { update(force: boolean): void },
      physical: boolean,
      key: string,
    ) => {
      morph.update(true);
      if (
        rebuildEntranceSurface(data, x, z, size, entries, (px, pz) =>
          this.world.generator.height(px, pz),
        )
      ) {
        const replacement = terrainGeometry(data, size, false);
        geometry.dispose();
        geometry.copy(replacement);
        replacement.dispose();
        visualChanged = true;
        resetCaveSkirts(geometry);
        if (physical) {
          this.terrainPhysics.add(key, data, x, z);
          changed.add(key);
        }
      }
      cutCaveSkirts(geometry, data.indices, x, z, size, this.skirtCuts);
    };
    for (const [key, chunk] of this.world.chunks.chunks) {
      const [x, z] = key.split(",").map(Number);
      refresh(
        chunk.data,
        chunk.terrainMesh.geometry,
        x,
        z,
        chunk.morph,
        true,
        key,
      );
    }
    for (const [key, chunk] of this.world.chunks.distantChunks) {
      const [x, z] = key.split(",").map(Number);
      refresh(chunk.data, chunk.mesh.geometry, x, z, chunk.morph, false, key);
    }
    if (visualChanged) this.world.chunks.revision++;
    if (changed.size) this.world.chunks.refreshDetails(changed);
  }
  private attach(data: CaveData): void {
    if (this.regions.has(data.network.region)) return;
    this.plans.set(data.network.region, data.network);
    this.fields.set(
      data.network.region,
      new CaveField(data.network, this.world.generator),
    );
    const region = new CaveRegion(
      data,
      this.world.scene,
      this.physics,
      this.assets,
      this.lighting,
      (id) => this.store.isRemoved(id),
    );
    this.regions.set(data.network.region, region);
    if (
      !this.store.underground.activatedRegions.includes(data.network.region)
    ) {
      this.store.underground.activatedRegions.push(data.network.region);
      this.store.survival.onChange(true);
    }
    this.refreshSurface();
    this.debugRevision++;
  }
  private plan(x: number, z: number): CaveNetwork | null {
    const key = `${x},${z}`;
    if (this.plans.has(key)) return this.plans.get(key)!;
    let plan = generateCaveNetwork(this.world.generator, x, z);
    if (
      plan &&
      !this.store.underground.activatedRegions.includes(key) &&
      plan.entrances.some((e) =>
        this.store.buildings
          .nearby(e.position[0], e.position[2], 96)
          .some(
            (p) =>
              p.type !== "torch" &&
              p.type !== "loot-bag" &&
              Math.abs(p.position[1] - e.position[1]) < 12 &&
              (e.profile
                ? entranceInfluence(e, p.position[0], p.position[2], 4)
                : entranceContains(e, p.position[0], p.position[2], 4)),
          ),
      )
    ) {
      this.store.underground.blockedRegions.push(key);
      this.world.config.caveBlockedRegions?.push(key);
      this.store.survival.onChange(true);
      plan = null;
    }
    this.plans.set(key, plan);
    if (plan) this.fields.set(key, new CaveField(plan, this.world.generator));
    if (this.plans.size > 24) {
      const oldest = [...this.plans.keys()].find(
        (k) => !this.regions.has(k) && k !== key,
      );
      if (oldest) {
        this.plans.delete(oldest);
        this.fields.delete(oldest);
      }
    }
    return plan;
  }
  private fieldAt(x: number, y: number, z: number): CaveField | null {
    const key = `${Math.floor(x / 512)},${Math.floor(z / 512)}`,
      field = this.fields.get(key);
    return field && field.density(x, y, z) < 0.7 ? field : null;
  }
  waterFloor(x: number, y: number, z: number): number {
    return this.fieldAt(x, y + 1, z)?.ground(x, z, y) ?? y;
  }
  surfaceHeight(x: number, z: number): number {
    let h = this.world.generator.height(x, z);
    for (const r of this.regions.values())
      h = Math.max(
        h,
        entranceSurfaceHeight(
          r.data.network.entrances,
          x,
          z,
          this.world.generator.height(x, z),
        ),
      );
    return h;
  }
  isBelowSurface(x: number, y: number, z: number): boolean {
    return y < this.surfaceHeight(x, z) - 2;
  }
  statusAt(
    x: number,
    y: number,
    z: number,
  ): "surface" | "ready" | "pending" | "invalid" {
    if (!this.isBelowSurface(x, y, z)) return "surface";
    const key = `${Math.floor(x / 512)},${Math.floor(z / 512)}`;
    if (!this.plans.has(key)) return "pending";
    const f = this.fieldAt(x, y + 1, z);
    if (!f) return "invalid";
    return this.regions.has(key) ? "ready" : "pending";
  }
  supports(x: number, y: number, z: number): boolean {
    if (!this.isBelowSurface(x, y, z)) return true;
    return this.regions.has(`${Math.floor(x / 512)},${Math.floor(z / 512)}`);
  }
  private prepareDetails(details: Detail[], cx: number, cz: number): Detail[] {
    const entries = [...this.regions.values()].flatMap(
        (r) => r.data.network.entrances,
      ),
      height = (x: number, z: number) => this.world.generator.height(x, z),
      size = this.world.config.chunkSize;
    for (const d of details) {
      const x = cx * size + d.x,
        z = cz * size + d.z;
      if (entries.some((e) => e.profile && entranceInfluence(e, x, z))) {
        const base = height(x, z);
        d.y += entranceSurfaceHeight(entries, x, z, base) - base;
      }
    }
    return details.concat(
      entranceGrass(
        entries,
        cx,
        cz,
        size,
        height,
        this.world.config.vegetationDensity,
      ),
    );
  }
  excludeDetail(x: number, z: number, detail?: Detail): boolean {
    for (const r of this.regions.values())
      for (const e of r.data.network.entrances) {
        if (!e.profile) {
          if (entranceContains(e, x, z, 2)) return true;
          continue;
        }
        if (
          entranceInfluence(e, x, z, 2) &&
          entranceBlocksDetail(
            e,
            x,
            z,
            detail?.kind ?? "grass",
            this.surfaceHeight(x, z),
          )
        )
          return true;
      }
    return false;
  }
  excludeWildlife(x: number, z: number): boolean {
    for (const r of this.regions.values())
      if (
        r.data.network.entrances.some((e) =>
          e.profile
            ? entranceInfluence(e, x, z, 5)
            : entranceContains(e, x, z, 5),
        )
      )
        return true;
    return false;
  }
  exposure(
    x: number,
    y: number,
    z: number,
  ): {
    temperature: number;
    depth: number;
    biome: string;
    enclosed: boolean;
    water: number;
  } | null {
    if (!this.isBelowSurface(x, y, z)) return null;
    const f = this.fieldAt(x, y + 1, z);
    if (!f) return null;
    const depth = this.surfaceHeight(x, z) - y,
      biome = caveBiome(f.network.temperature, depth, f.network.geology),
      enclosed = !f.network.entrances.some((e) =>
        e.profile
          ? entranceDistance(e, x, f.height(x, z), z) < 0
          : entranceContains(e, x, z, 1),
      );
    let water = -Infinity;
    const region = this.regions.get(f.network.region);
    if (region)
      for (let i = 0; i < region.data.water.length; i += 9) {
        const a = region.data.water,
          ox = f.network.origin[0],
          oz = f.network.origin[2];
        if (
          x >= Math.min(a[i], a[i + 3], a[i + 6]) + ox &&
          x <= Math.max(a[i], a[i + 3], a[i + 6]) + ox &&
          z >= Math.min(a[i + 2], a[i + 5], a[i + 8]) + oz &&
          z <= Math.max(a[i + 2], a[i + 5], a[i + 8]) + oz
        )
          water = Math.max(water, a[i + 1] + f.network.origin[1]);
      }
    return {
      temperature: caveTemperatures[biome],
      depth,
      biome,
      enclosed,
      water,
    };
  }
  environment(e: Environment): Environment {
    if (
      this.store.inventory.get(30 + this.store.selectedSlot)?.itemId === "torch"
    )
      e = { ...e, heat: e.heat + 1.5 };
    const c = this.exposure(...e.position);
    if (!c?.enclosed) return e;
    return {
      ...e,
      temperature: c.temperature,
      roofed: true,
      sheltered: true,
      windChill: 0,
      weatherWetting: 0,
      temperatureResponse: 1,
      inWater: e.position[1] < c.water + 0.15,
    };
  }
  canBuild(p: BuildingPlacement): { ok: boolean; error?: string } {
    for (const f of this.fields.values())
      for (const e of f.network.entrances)
        if (
          p.position[1] > e.position[1] - e.drop - 4 &&
          (e.profile
            ? entranceInfluence(e, p.position[0], p.position[2], 3)
            : entranceContains(e, p.position[0], p.position[2], 3)) &&
          p.type !== "torch"
        )
          return {
            ok: false,
            error: "Keep the cave entrance clear. Build beside the opening.",
          };
    return { ok: true };
  }
  private seedDungeon(x: number, y: number, z: number): void {
    const f = this.fieldAt(x, y, z);
    if (
      !this.isBelowSurface(x, y, z) ||
      !f ||
      !this.store.ready ||
      this.store.lastError
    )
      return;
    const region = this.regions.get(f.network.region);
    if (!region) return;
    let changed = false;
    for (const crate of region.data.crates) {
      if (Object.hasOwn(this.store.underground.containers, crate.id)) continue;
      const id = this.store.buildings.createDungeonCrate(
        crate.position,
        crate.loot,
      );
      this.store.underground.containers[crate.id] = id;
      changed = true;
    }
    if (changed) {
      this.store.buildings.touch();
      this.store.survival.onChange(true);
    }
  }
  update(
    dt: number,
    position: THREE.Vector3,
    camera: THREE.Camera,
    hour: number,
    time: number,
    active: boolean,
  ): void {
    const key = `${this.store.seed}:${this.store.generation.version}`;
    if (key !== this.revision || this.stateReference !== this.store.underground)
      this.reset();
    this.elapsed += dt;
    const cx = Math.floor(position.x / CAVE_REGION_SIZE),
      cz = Math.floor(position.z / CAVE_REGION_SIZE),
      center = `${cx},${cz}`;
    if (center !== this.center) {
      this.center = center;
      this.pendingPlans = [];
      for (let z = -1; z <= 1; z++)
        for (let x = -1; x <= 1; x++)
          this.pendingPlans.push({ x: cx + x, z: cz + z });
      this.pendingPlans.sort(
        (a, b) =>
          (a.x - cx) ** 2 + (a.z - cz) ** 2 - (b.x - cx) ** 2 - (b.z - cz) ** 2,
      );
    }
    const next = this.pendingPlans.shift();
    if (next) this.plan(next.x, next.z);
    if (this.elapsed > 0.4 || next) {
      this.elapsed = 0;
      const wanted = [...this.plans.values()]
          .filter((n): n is CaveNetwork => Boolean(n))
          .map((n) => ({
            n,
            d: Math.min(
              ...n.nodes.map((v) =>
                Math.hypot(
                  v.position[0] - position.x,
                  v.position[2] - position.z,
                ),
              ),
              ...n.entrances.map((e) =>
                Math.hypot(
                  e.position[0] - position.x,
                  e.position[2] - position.z,
                ),
              ),
            ),
          }))
          .filter(
            (n) =>
              n.d < 190 ||
              (n.n.region === center &&
                this.isBelowSurface(position.x, position.y, position.z)),
          )
          .sort((a, b) => a.d - b.d)
          .slice(0, 3),
        wantedKeys = new Set(wanted.map((w) => w.n.region));
      for (const [id, r] of this.regions)
        if (
          !wantedKeys.has(id) &&
          !(
            id === center &&
            this.isBelowSurface(position.x, position.y, position.z)
          )
        ) {
          this.regions.delete(id);
          this.refreshSurface();
          r.dispose();
          this.debugRevision++;
        }
      this.streaming.setWanted(
        wanted.map((w) => {
          const [x, z] = w.n.region.split(",").map(Number);
          return { x, z };
        }),
        new Set(this.regions.keys()),
      );
    }
    this.streaming.pump();
    this.seedDungeon(position.x, position.y, position.z);
    const exposure = this.exposure(position.x, position.y - 1, position.z),
      inside = Boolean(exposure?.enclosed);
    this.lighting.update(
      camera,
      this.store,
      this.regions.values(),
      hour,
      time,
      true,
    );
    this.atmosphere.update(camera, time, inside, active);
    for (const r of this.regions.values()) {
      r.group.visible = this.options.visible;
      r.mesh.material = this.assets.rock;
    }
    this.assets.rock.wireframe = this.options.wireframe;
    if (exposure) this.world.caveTemperature = exposure.temperature;
    this.world.underground = inside
      ? Math.min(1, Math.max(0, (exposure!.depth - 3) / 12))
      : 0;
    uiBindings.hidden("underground-status", !exposure || !this.options.biomes);
    this.hudElapsed += dt;
    if (this.hudElapsed > 0.2) {
      this.hudElapsed = 0;
      uiBindings.text(
        "underground-status",
        exposure
          ? `${exposure.biome} · ${exposure.depth.toFixed(0)} m below surface`
          : "",
      );
    }
    Object.assign(this.diagnostics, {
      active: this.regions.size,
      queued: this.streaming.queued,
      generationMs: Math.round(this.streaming.generationMs),
      memoryMiB: Number(
        (
          [...this.regions.values()].reduce((s, r) => s + r.bytes, 0) / 1048576
        ).toFixed(1),
      ),
      biome: exposure?.biome ?? "Surface",
      region: center,
      status: this.streaming.lastError || "Ready",
    });
    this.graph.visible =
      this.options.graph ||
      this.options.boundaries ||
      this.options.entrances ||
      this.options.oreMarkers;
    if (
      this.graph.visible &&
      (this.drawnRevision !== this.debugRevision ||
        this.graph.userData.options !== JSON.stringify(this.options))
    )
      this.drawDebug();
  }
  private drawDebug(): void {
    this.clearDebug();
    this.drawnRevision = this.debugRevision;
    this.graph.userData.options = JSON.stringify(this.options);
    for (const region of this.regions.values()) {
      const n = region.data.network;
      if (this.options.graph) {
        const p: number[] = [];
        for (const e of n.edges)
          for (let i = 1; i < e.points.length; i++)
            p.push(...e.points[i - 1], ...e.points[i]);
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
        this.debugGeometries.push(g);
        this.graph.add(new THREE.LineSegments(g, this.debugMaterial));
      }
      if (this.options.boundaries) {
        const box = new THREE.BoxGeometry(512, 100, 512),
          g = new THREE.EdgesGeometry(box);
        box.dispose();
        this.debugGeometries.push(g);
        const lines = new THREE.LineSegments(g, this.debugMaterial);
        lines.position.set(
          n.origin[0] + 256,
          n.origin[1] + 30,
          n.origin[2] + 256,
        );
        this.graph.add(lines);
      }
      const positions = [
        ...(this.options.entrances ? n.entrances.map((e) => e.position) : []),
        ...(this.options.oreMarkers
          ? region.data.ores.map((o) => o.position)
          : []),
      ];
      for (const p of positions) {
        const m = new THREE.Mesh(this.markerGeometry, this.markerMaterial);
        m.position.set(p[0], p[1] + 2, p[2]);
        m.renderOrder = 100;
        this.graph.add(m);
      }
    }
  }
  private clearDebug(): void {
    this.graph.clear();
    for (const g of this.debugGeometries) g.dispose();
    this.debugGeometries = [];
  }
  teleport(underground: boolean, position: THREE.Vector3): void {
    let plans = [...this.plans.values()].filter((p): p is CaveNetwork =>
      Boolean(p),
    );
    if (!plans.length) {
      const cx = Math.floor(position.x / 512),
        cz = Math.floor(position.z / 512);
      for (let z = -2; z <= 2; z++)
        for (let x = -2; x <= 2; x++) {
          const p = this.plan(cx + x, cz + z);
          if (p) plans.push(p);
        }
    }
    const n = plans.sort(
      (a, b) =>
        Math.hypot(
          a.entrances[0].position[0] - position.x,
          a.entrances[0].position[2] - position.z,
        ) -
        Math.hypot(
          b.entrances[0].position[0] - position.x,
          b.entrances[0].position[2] - position.z,
        ),
    )[0];
    if (!n) {
      this.onMessage(
        "No dry cave entrance in the bounded search. Explore higher ground.",
      );
      return;
    }
    const e = n.entrances[0],
      outside = entranceWorld(e, -18),
      aim = entranceWorld(e, 4),
      room = n.nodes[2],
      field =
        this.fields.get(n.region) ?? new CaveField(n, this.world.generator);
    this.onTeleport(
      underground
        ? [
            room.position[0],
            field.ground(room.position[0], room.position[2], room.position[1]) +
              0.15,
            room.position[2],
          ]
        : [outside[0], field.height(outside[0], outside[1]) + 0.15, outside[1]],
      underground ? n.nodes[3].position : [aim[0], e.position[1] + 3, aim[1]],
    );
  }
  controls(
    gui: GUI,
    camera: THREE.Camera,
    physicsDebug: { enabled: boolean },
  ): void {
    const quality = gui.addFolder("Underground lighting");
    quality.add(this.lighting, "limit", 1, 8, 1).name("Nearby dynamic lights");
    quality.add(this.atmosphere, "enabled").name("Dust, drips & ambience");
    quality.close();
    if (!import.meta.env.DEV) return;
    const f = gui.addFolder("Underground workshop");
    f.add({ retry: () => this.streaming.reset() }, "retry").name(
      "Retry cave worker",
    );
    f.add(
      {
        kit: () => {
          const inventory = this.store.inventory,
            result = inventory.atomic(
              (d) =>
                addToDraft(d, "torch", 5, undefined, inventory.isLocked) ===
                  0 &&
                addToDraft(
                  d,
                  "reinforced-pickaxe",
                  1,
                  undefined,
                  inventory.isLocked,
                ) === 0 &&
                addToDraft(d, "campfire", 1, undefined, inventory.isLocked) ===
                  0 &&
                addToDraft(d, "wood", 30, undefined, inventory.isLocked) === 0,
            );
          if (result.ok) {
            const torch = inventory.slots.findIndex(
                (a) => a?.itemId === "torch",
              ),
              empty = inventory.slots.findIndex(
                (a, i) => i >= 30 && i < 36 && !a && !inventory.isLocked(i),
              );
            if (torch >= 0 && empty >= 0) {
              inventory.move(torch, empty);
              this.store.selectSlot(empty - 30);
            }
            this.store.survival.onChange(true);
          }
          this.onMessage(
            result.ok
              ? "Cave supplies added; torch equipped in an empty hotbar slot."
              : "Make room for cave supplies first.",
          );
        },
      },
      "kit",
    ).name("Grant cave exploration kit");
    for (const [key, name] of [
      ["graph", "Show cave network"],
      ["boundaries", "Show region boundaries"],
      ["wireframe", "Cave wireframe"],
      ["entrances", "Entrance markers"],
      ["oreMarkers", "Ore markers"],
      ["biomes", "Show underground biome"],
      ["visible", "Show cave geometry"],
    ] as const)
      f.add(this.options, key).name(name);
    f.add(physicsDebug, "enabled").name("Physics colliders");
    f.add(
      { entrance: () => this.teleport(false, camera.position) },
      "entrance",
    ).name("Go to nearest entrance");
    f.add(
      { chamber: () => this.teleport(true, camera.position) },
      "chamber",
    ).name("Go to underground chamber");
    for (const [key, name] of [
      ["active", "Active cave regions"],
      ["queued", "Worker queue"],
      ["generationMs", "Mesh generation ms"],
      ["memoryMiB", "Cave buffers MiB"],
      ["biome", "Underground biome"],
      ["region", "Cave region"],
      ["status", "Streaming status"],
    ] as const)
      f.add(this.diagnostics, key).name(name).listen().disable();
    f.close();
  }
  async warm(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
  ): Promise<void> {
    const geometry = new THREE.BoxGeometry(1, 1, 1),
      count = geometry.getAttribute("position").count;
    geometry.setAttribute(
      "color",
      new THREE.BufferAttribute(new Float32Array(count * 3).fill(0.3), 3),
    );
    geometry.setAttribute(
      "entryGlow",
      new THREE.BufferAttribute(new Float32Array(count), 1),
    );
    try {
      for (const material of [this.assets.rock, this.assets.water]) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.frustumCulled = false;
        await renderer.compileAsync(mesh, camera, this.world.scene);
      }
      for (const material of [
        this.assets.ore,
        this.assets.wood,
        this.assets.glow,
      ]) {
        const mesh = new THREE.InstancedMesh(geometry, material, 1024);
        mesh.count = 1;
        mesh.setMatrixAt(0, new THREE.Matrix4());
        mesh.setColorAt(0, new THREE.Color("white"));
        mesh.frustumCulled = false;
        try {
          await renderer.compileAsync(mesh, camera, this.world.scene);
        } finally {
          mesh.dispose();
        }
      }
      await this.lighting.warm(renderer, camera, this.world.scene);
      await this.atmosphere.warm(renderer, camera, this.world.scene);
    } finally {
      geometry.dispose();
    }
  }
  dispose(): void {
    this.streaming.dispose();
    for (const r of this.regions.values()) r.dispose();
    this.regions.clear();
    this.plans.clear();
    this.fields.clear();
    this.pendingPlans = [];
    this.lighting.dispose();
    this.atmosphere.dispose();
    this.clearDebug();
    this.graph.removeFromParent();
    this.debugMaterial.dispose();
    this.markerMaterial.dispose();
    this.markerGeometry.dispose();
    for (const m of [
      this.assets.rock,
      this.assets.ore,
      this.assets.wood,
      this.assets.glow,
      this.assets.water,
      this.assets.surfaceRock,
    ])
      m.dispose();
    for (const g of [
      this.assets.cone,
      this.assets.crystal,
      this.assets.box,
      this.assets.stone,
    ])
      g.dispose();
    uiBindings.hidden("underground-status", true);
    this.terrainPhysics.externalResource = () => undefined;
    this.terrainPhysics.removeExternalResource = () => {};
    this.world.chunks.prepareDetails = (details) => details;
    this.world.chunks.prepareData = () => {};
    this.world.chunks.prepareGeometry = () => {};
  }
}
