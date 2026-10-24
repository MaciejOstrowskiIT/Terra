import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import {
  Scene,
  PerspectiveCamera,
  InstancedMesh,
  Matrix4,
  Vector3,
} from "three/webgpu";
import { WeatherSimulation } from "../src/weather/WeatherSimulation";
import { WeatherRegions } from "../src/weather/WeatherRegion";
import {
  conditions,
  emptyWeatherOverride,
  weatherPresets,
  type WeatherSample,
} from "../src/weather/WeatherState";
import { previewWeather } from "../src/weather/WeatherPreview";
import { surfaceHistory } from "../src/weather/SnowAccumulationSystem";
import { WetSurfaceSystem } from "../src/weather/WetSurfaceSystem";
import { fieldTexture, weatherUniforms } from "../src/weather/WeatherUniforms";
import {
  roofHeight,
  rasterizeRoofCover,
  weatherExposure,
  wildlifeWeatherPolicy,
} from "../src/weather/WeatherExposure";
import { LightningSystem } from "../src/weather/LightningSystem";
import {
  PrecipitationSystem,
  particleBudget,
  precipitationCapacity,
} from "../src/weather/PrecipitationSystem";
import {
  IndexedDBMutationRepository,
  WorldMutationStore,
  SAVE_VERSION,
} from "../src/persistence/WorldMutationStore";
import { defaultConfig } from "../src/world/types";
import { TerrainGenerator } from "../src/world/TerrainGenerator";
import { PhysicsWorld } from "../src/physics/PhysicsWorld";
import { InventoryService } from "../src/inventory/InventoryService";
import { BuildingService } from "../src/building/BuildingService";
import {
  buildingRegistry,
  type BuildingType,
} from "../src/building/BuildingRegistry";
import { snapPlacement } from "../src/building/BuildingSnapping";
import { CraftingService } from "../src/crafting/CraftingService";
import {
  SurvivalService,
  type Environment,
} from "../src/survival/SurvivalService";
import { EnvironmentSampler } from "../src/survival/Environment";
import {
  AnimalAIController,
  type AIContext,
} from "../src/wildlife/AnimalAIController";
import { animalRegistry } from "../src/wildlife/AnimalRegistry";
import type { AnimalRecord } from "../src/wildlife/WildlifeService";

const simulation = (
  seed = "weather-fixture",
  temperature = 18,
  moisture = 0.7,
  generator: 1 | 2 = 2,
) => {
  const sim = new WeatherSimulation();
  sim.restore(null, seed, generator);
  sim.bindClimate(() => ({ temperature, moisture }));
  return sim;
};
const forced = (condition: (typeof conditions)[number]): WeatherSample =>
  previewWeather(simulation(), { ...emptyWeatherOverride(), condition }, 0, 0);
const numeric = [
  "cloud",
  "precipitation",
  "snow",
  "windX",
  "windZ",
  "temperatureOffset",
  "temperature",
  "humidity",
  "fog",
  "lightning",
] as const;
const flatTerrain = () =>
  new TerrainGenerator({
    ...defaultConfig,
    generatorVersion: 1,
    heightScale: 0,
    amplitude: 0,
    seaLevel: -20,
    vegetationDensity: 0,
  });
const home = () => {
  const inventory = new InventoryService();
  inventory.add("wood", 1000);
  inventory.add("campfire", 1);
  const buildings = new BuildingService(inventory);
  buildings.restore(null, "weather-home");
  const rootResult = buildings.place(
    {
      type: "foundation",
      position: [0, 0.18, 0],
      yaw: 0,
      grounded: true,
      supportIds: [],
    },
    () => ({ ok: true }),
  );
  const root = buildings.get(rootResult.id!)!;
  const attach = (
    type: BuildingType,
    parent = root,
    socket = "edge-0-wall",
  ) => {
    const r = buildings.place(
      snapPlacement(buildingRegistry.get(type)!, parent, socket)!,
      () => ({ ok: true }),
    );
    expect(r.ok, r.error).toBe(true);
    return buildings.get(r.id!)!;
  };
  const wall = attach("wall");
  attach("wall", root, "edge-1-wall");
  attach("wall", root, "edge-3-wall");
  const doorway = attach("doorway", root, "edge-2-wall"),
    door = attach("door", doorway, "opening"),
    roof = attach("roof", wall, "top");
  const survival = new SurvivalService(
    inventory,
    buildings,
    new CraftingService(inventory),
  );
  return { inventory, buildings, survival, door, roof };
};

describe("deterministic regional weather", () => {
  it("is independent of region visiting and chunk loading order, including cache eviction", () => {
    const a = simulation(),
      b = simulation();
    const expected = a.sample(-3200, 7700, 1483);
    for (let i = 0; i < 120; i++) b.sample(i * 4700, -i * 2900, 9000 + i);
    expect(b.regions.count).toBeLessThanOrEqual(64);
    expect(b.sample(-3200, 7700, 1483)).toEqual(expected);
  });
  it("interpolates continuously through positive and negative weather/chunk borders", () => {
    const s = simulation();
    for (const time of [0, 719.9, 720, 2400])
      for (const x of [-3072, -128, 0, 128, 1536, 3072]) {
        const a = s.sample(x - 0.001, 142, time),
          b = s.sample(x + 0.001, 142, time);
        for (const k of numeric)
          expect(Math.abs(a[k] - b[k]), k).toBeLessThan(0.001);
      }
  });
  it("has smooth temporal transitions and regional differences", () => {
    const s = simulation();
    let differences = 0,
      changes = 0;
    for (let t = 0; t < 6000; t += 30) {
      const a = s.sample(300, 50, t),
        b = s.sample(300, 50, t + 0.1),
        far = s.sample(14000, -17000, t);
      for (const k of numeric)
        expect(Math.abs(a[k] - b[k]), k).toBeLessThan(0.06);
      if (Math.abs(a.precipitation - far.precipitation) > 0.1) differences++;
      if (t && a.condition !== s.sample(300, 50, t - 30).condition) changes++;
    }
    expect(differences).toBeGreaterThan(20);
    expect(changes).toBeGreaterThan(0);
    expect(changes).toBeLessThan(30);
  });
  it("gives arid climates less precipitation across the same fronts", () => {
    const dry = simulation("climate", 25, 0.05),
      wet = simulation("climate", 25, 0.95);
    let dryRain = 0,
      wetRain = 0;
    for (let i = 0; i < 120; i++) {
      dryRain += dry.sample(i * 400, 0, i * 120).precipitation;
      wetRain += wet.sample(i * 400, 0, i * 120).precipitation;
    }
    expect(wetRain).toBeGreaterThan(dryRain * 1.5);
  });
  it("selects snowfall in freezing climates and rain in warm climates", () => {
    const cold = simulation("snow", -18, 0.9),
      warm = simulation("snow", 28, 0.9);
    let snowing = 0,
      raining = 0;
    for (let i = 0; i < 60; i++) {
      const c = cold.sample(i * 500, 0, i * 200),
        w = warm.sample(i * 500, 0, i * 200);
      expect(c.snow).toBe(1);
      expect(c.lightning).toBe(0);
      expect(w.snow).toBe(0);
      if (c.precipitation > 0.08) {
        snowing++;
        expect(c.precipitationType).toBe("snow");
        expect(["Light Snow", "Blizzard"]).toContain(c.condition);
      }
      if (w.precipitation > 0.08) {
        raining++;
        expect(w.precipitationType).toBe("rain");
      }
    }
    expect(snowing).toBeGreaterThan(5);
    expect(raining).toBeGreaterThan(5);
  });
  it("uses one consistent wind vector and smooth deterministic gusts", () => {
    const s = simulation();
    for (let t = 0; t < 200; t += 0.7) {
      const a = s.sample(100, 200, t),
        b = s.sample(100, 200, t + 0.1);
      expect(a.windSpeed).toBeCloseTo(Math.hypot(a.windX, a.windZ), 12);
      expect(Math.abs(a.windSpeed - b.windSpeed)).toBeLessThan(0.1);
    }
  });
  it("produces equal time and weather at 30, 60 and 144 FPS", () => {
    const sims = [30, 60, 144].map((fps) => {
      const s = simulation();
      for (let i = 0; i < fps * 90; i++) s.advance(1 / fps);
      return s;
    });
    for (const s of sims) {
      expect(s.time).toBeCloseTo(90, 7);
      expect(s.sample(234, 987)).toEqual(sims[0].sample(234, 987));
    }
    const t = sims[0].time;
    for (const bad of [NaN, Infinity, -1, 0]) sims[0].advance(bad);
    expect(sims[0].time).toBe(t);
  });
  it("isolates world seed and generator version", () => {
    const a = simulation("a"),
      b = simulation("b"),
      legacy = simulation("a", 18, 0.7, 1);
    expect(a.key).not.toBe(legacy.key);
    expect(a.sample(3100, 600, 1234)).not.toEqual(b.sample(3100, 600, 1234));
    expect(a.sample(3100, 600, 1234)).not.toEqual(
      legacy.sample(3100, 600, 1234),
    );
  });
  it("bounds regional caching without storing an infinite world snapshot", () => {
    const regions = new WeatherRegions("bounded", () => ({
      temperature: 10,
      moisture: 0.5,
    }));
    for (let i = 0; i < 2000; i++) regions.get(i, -i);
    expect(regions.count).toBe(regions.capacity);
    expect(Object.keys(simulation().snapshot()).sort()).toEqual([
      "calmStart",
      "settings",
      "time",
      "version",
    ]);
  });
});

describe("weather recovery and developer controls", () => {
  it("recovers the same weather and surface history without offline progression", () => {
    const a = simulation();
    a.advance(1480.28);
    a.settings.quality = "high";
    const saved = a.snapshot(),
      b = simulation();
    b.restore(saved, "weather-fixture", 2);
    b.bindClimate(() => ({ temperature: 18, moisture: 0.7 }));
    expect(b.sample(100, 500)).toEqual(a.sample(100, 500));
    expect(surfaceHistory(b, 100, 500)).toEqual(surfaceHistory(a, 100, 500));
    expect(b.time).toBe(saved.time);
    expect(b.settings.quality).toBe("high");
  });
  it("sanitizes invalid settings and offers bounded increasing quality budgets", () => {
    const sim = simulation();
    sim.restore(
      {
        version: 1,
        time: -5,
        settings: { quality: "bad", volume: 900, intensity: -4, muted: true },
      },
      "bad",
      2,
    );
    expect(sim.time).toBe(0);
    expect(sim.settings).toMatchObject({
      quality: "medium",
      volume: 1,
      intensity: 0.25,
      muted: true,
    });
    const values = Object.values(weatherPresets).map((p) => p.particles);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    for (const p of Object.values(weatherPresets))
      expect(
        particleBudget(p.particles, forced("Heavy Rain")),
      ).toBeLessThanOrEqual(precipitationCapacity);
    expect(particleBudget(1e6, forced("Thunderstorm"))).toBe(
      precipitationCapacity,
    );
    expect(particleBudget(2000, forced("Clear"))).toBe(0);
  });
  it("keeps forced conditions, wind and accelerated preview time out of persistent state", () => {
    const sim = simulation(),
      before = sim.snapshot();
    const sample = previewWeather(
      sim,
      {
        ...emptyWeatherOverride(),
        condition: "Blizzard",
        wind: 12,
        direction: 90,
        cloud: 0.9,
        speed: 30,
      },
      10,
      20,
      50000,
    );
    expect(sample.snow).toBe(1);
    expect(sample.temperature).toBeLessThan(0);
    expect(sample.windX).toBeCloseTo(0);
    expect(sample.windZ).toBeCloseTo(12);
    expect(sim.snapshot()).toEqual(before);
  });
  it("migrates a version 7 world and persists versioned weather atomically with existing progress", async () => {
    const repository = await IndexedDBMutationRepository.open(
      "stage10-weather-save",
    );
    const store = new WorldMutationStore(repository, 60000);
    try {
      await store.loadSeed("old-world", {
        ...defaultConfig,
        generatorVersion: 1,
      });
      store.inventory.add("wood", 17);
      store.survival.state.realElapsed = 550;
      const legacy = { ...store.snapshot(), version: 7, weather: undefined };
      await store.loadSeed("other");
      await repository.save(legacy as never);
      await store.loadSeed("old-world");
      expect(store.generation.version).toBe(1);
      expect(store.inventory.count("wood")).toBe(17);
      expect(store.weather.time).toBe(550);
      store.weather.advance(12.5);
      store.weather.settings.reducedFlashes = true;
      store.survival.onChange();
      await store.flush();
      const saved = (await repository.load("old-world")) as ReturnType<
        typeof store.snapshot
      >;
      expect(saved.version).toBe(SAVE_VERSION);
      expect(saved.weather?.time).toBe(562.5);
      expect(saved.weather?.settings.reducedFlashes).toBe(true);
      await store.loadSeed("other");
      expect(store.weather.time).toBe(0);
      await store.loadSeed("old-world");
      expect(store.weather.time).toBe(562.5);
    } finally {
      store.dispose();
    }
  });
});

describe("precipitation, exposure and ecosystem effects", () => {
  it("amortizes surface history work and commits coherent fields without replacing buffers", () => {
    const sim = simulation(),
      sample = vi.spyOn(sim, "sample").mockReturnValue(forced("Blizzard")),
      surfaces = new WetSurfaceSystem(),
      buildings = new BuildingService(new InventoryService()),
      buffer = fieldTexture.image.data;
    surfaces.reset();
    for (let frame = 0; frame < 9; frame++) {
      sample.mockClear();
      surfaces.update(1 / 60, 600, 0, sim, buildings, 0.7, -1, 900);
      expect(sample.mock.calls.length).toBeLessThanOrEqual(72);
    }
    expect(fieldTexture.image.data).toBe(buffer);
    expect(weatherUniforms.fieldOrigin.value.x).toBe(-512);
    expect((buffer as Uint8Array)[1]).toBe(Math.round(0.7 * 255));
    sample.mockClear();
    surfaces.update(3, 600, 0, sim, buildings, 0.7, -1, 900);
    expect(sample).not.toHaveBeenCalled();
  });
  it("reconstructs wet surfaces and snow, then dries and melts in warmth", () => {
    const s = simulation(),
      sample = vi.spyOn(s, "sample");
    sample.mockReturnValue(forced("Heavy Rain"));
    expect(surfaceHistory(s, 0, 0, 360).wetness).toBeGreaterThan(0.8);
    sample.mockReturnValue(forced("Blizzard"));
    expect(surfaceHistory(s, 0, 0, 360).snow).toBe(1);
    const snow = forced("Blizzard"),
      clear = forced("Clear");
    sample.mockImplementation((_x, _z, time = 0) =>
      time < 360 ? snow : clear,
    );
    const melting = surfaceHistory(s, 0, 0, 510).snow;
    expect(melting).toBeLessThan(1);
    expect(surfaceHistory(s, 0, 0, 900)).toEqual({ wetness: 0, snow: 0 });
  });
  it("roofs stop most wetting, enclosure blocks wind, and open doors reduce shelter", () => {
    const { buildings, survival, door, roof } = home(),
      sampler = new EnvironmentSampler(buildings),
      terrain = flatTerrain(),
      rain = forced("Heavy Rain");
    expect(roofHeight(buildings, 0, 0)).toBeGreaterThan(3);
    expect(roofHeight(buildings, 20, 20)).toBe(-10000);
    const inside = sampler.sample(
        [0, 0.4, 0],
        terrain,
        survival,
        false,
        false,
        rain,
      ),
      outside = sampler.sample(
        [20, 0.4, 20],
        terrain,
        survival,
        false,
        false,
        rain,
      );
    expect(inside.roofed).toBe(true);
    expect(inside.sheltered).toBe(true);
    expect(inside.weatherWetting!).toBeLessThan(outside.weatherWetting! * 0.1);
    door.doorOpen = true;
    buildings.touch(false);
    const open = sampler.sample(
      [0, 0.4, 0],
      terrain,
      survival,
      false,
      false,
      rain,
    );
    expect(open.roofed).toBe(true);
    expect(open.sheltered).toBe(false);
    expect(open.windChill!).toBeGreaterThan(inside.windChill!);
    expect(buildings.demolish(roof.id, true).ok).toBe(true);
    expect(
      sampler.sample([0, 0.4, 0], terrain, survival, false, false, rain).roofed,
    ).toBe(false);
  });
  it("rasterizes small roofs into the surface mask and invalidates removed cover", () => {
    const { buildings, roof } = home(),
      pixels = new Float32Array(64 * 64 * 4);
    rasterizeRoofCover(buildings, pixels, -64, -64, 64, 128);
    expect(pixels[(32 * 64 + 32) * 4]).toBeCloseTo(3.98);
    expect(pixels[0]).toBe(-10000);
    expect(buildings.demolish(roof.id, true).ok).toBe(true);
    rasterizeRoofCover(buildings, pixels, -64, -64, 64, 128);
    expect(pixels[(32 * 64 + 32) * 4]).toBe(-10000);
  });
  it("uses existing wetness and temperature stats, with campfire protection during a blizzard", () => {
    const { buildings, survival } = home(),
      other = home().survival,
      s = forced("Blizzard"),
      e = weatherExposure(s, false, false);
    const exposed: Environment = {
      position: [0, 0.4, 0],
      temperature: -12,
      windChill: e.chill,
      weatherWetting: e.wetting,
      temperatureResponse: e.response,
      sheltered: false,
      heat: 0,
      inWater: false,
      moving: false,
      sprinting: false,
    };
    const fire = buildings.place(
      {
        type: "campfire",
        position: [0.6, 0.4, 0],
        yaw: 0,
        grounded: true,
        supportIds: [],
      },
      () => ({ ok: true }),
    );
    expect(fire.ok, fire.error).toBe(true);
    expect(survival.addFuel(fire.id!)).toBe(true);
    expect(survival.toggleFire(fire.id!)).toBe(true);
    const sheltered = new EnvironmentSampler(buildings).sample(
      [0, 0.4, 0],
      flatTerrain(),
      survival,
      false,
      false,
      s,
    );
    expect(sheltered.heat).toBeGreaterThan(10);
    for (let i = 0; i < 120; i++) {
      other.step(1, exposed);
      survival.step(1, { ...sheltered, temperature: -12 });
    }
    expect(other.stats.wetness).toBeGreaterThan(25);
    expect(other.stats.bodyTemperature).toBeLessThan(
      survival.stats.bodyTemperature,
    );
    expect(survival.stats.wetness).toBeLessThan(1);
    expect(weatherExposure(s, true, true, true).wetting).toBe(0);
  });
  it("blizzards accelerate cooling relative to calm air at the same temperature", () => {
    const a = home().survival,
      b = home().survival,
      s = forced("Blizzard"),
      effects = weatherExposure(s, false, false);
    const base: Environment = {
      position: [0, 0, 0],
      temperature: 0,
      sheltered: false,
      heat: 0,
      inWater: false,
      moving: false,
      sprinting: false,
    };
    for (let i = 0; i < 300; i++) {
      a.step(1, base);
      b.step(1, {
        ...base,
        windChill: effects.chill,
        temperatureResponse: effects.response,
      });
    }
    expect(b.stats.bodyTemperature).toBeLessThan(a.stats.bodyTemperature - 0.5);
  });
  it("lets wolves tolerate light rain and makes rabbits and deer seek cover in severe weather", () => {
    expect(wildlifeWeatherPolicy("wolf", forced("Light Rain"))).toEqual({
      activity: 1,
      seekCover: false,
    });
    expect(
      wildlifeWeatherPolicy("rabbit", forced("Light Rain")).seekCover,
    ).toBe(true);
    expect(
      wildlifeWeatherPolicy("deer", forced("Blizzard")).activity,
    ).toBeLessThan(0.5);
  });
  it("uses the existing AI goals for shelter but preserves immediate combat and flight priorities", () => {
    for (const species of ["rabbit", "wolf"] as const) {
      const record: AnimalRecord = {
        id: `test-${species}`,
        species,
        origin: [0, 0, 0],
        position: [0, 0, 0],
        health: 100,
        dead: false,
        harvested: false,
        respawnAt: 0,
        carcassUntil: 0,
        generation: 0,
      };
      const ai = new AnimalAIController(record, animalRegistry.get(species)!),
        target = {
          id: "player",
          position: [0, 0, 8] as [number, number, number],
          alive: true,
          noise: 1,
        };
      const c: AIContext = {
        now: 10,
        getTarget: () => target,
        findThreat: () => null,
        visible: () => true,
        attack: () => {},
        weather: () => ({ activity: 0.35, seekCover: true, cover: [10, 0, 0] }),
      };
      ai.tick(0.2, c);
      expect(ai.destination).toEqual([10, 0, 0]);
      ai.notice(target, true);
      ai.tick(1, c);
      ai.tick(0.2, { ...c, now: 11 });
      expect(ai.target).toBe("player");
      expect(ai.state).toBe(species === "rabbit" ? "Flee" : "Chase");
      expect(ai.destination).not.toEqual([10, 0, 0]);
    }
  });
  it("pools bounded particles/splashes, clips roofs, handles unloaded chunks and hides rain underwater", async () => {
    const physics = await PhysicsWorld.create(),
      scene = new Scene(),
      { buildings } = home(),
      terrain = flatTerrain(),
      camera = new PerspectiveCamera(),
      rain = forced("Heavy Rain");
    const precipitation = new PrecipitationSystem(
      scene,
      physics,
      buildings,
      () => terrain,
    );
    precipitation.reset("particle-test");
    camera.position.set(0, 1.7, 0);
    const meshes = [...scene.children] as InstancedMesh[],
      matrices = meshes.map((m) => m.instanceMatrix.array),
      geometries = meshes.map((m) => m.geometry),
      matrix = new Matrix4(),
      position = new Vector3();
    let splashes = 0;
    try {
      for (let i = 0; i < 80; i++) {
        precipitation.update(rain, i * 0.05, camera, 5000, true);
        splashes += precipitation.diagnostics.splashes;
      }
      expect(scene.children).toEqual(meshes);
      meshes.forEach((m, i) => {
        expect(m.instanceMatrix.array).toBe(matrices[i]);
        expect(m.geometry).toBe(geometries[i]);
      });
      expect(precipitation.diagnostics.particles).toBeLessThanOrEqual(2000);
      expect(precipitation.diagnostics.cachedGround).toBeLessThanOrEqual(512);
      expect(splashes).toBeGreaterThan(0);
      for (let i = 0; i < meshes[0].count; i++) {
        meshes[0].getMatrixAt(i, matrix);
        position.setFromMatrixPosition(matrix);
        if (Math.abs(position.x) < 0.5 && Math.abs(position.z) < 0.5)
          expect(position.y).toBeGreaterThan(3.9);
      }
      camera.position.y = -22;
      precipitation.update(rain, 5, camera, 2000, true);
      expect(precipitation.diagnostics.particles).toBe(0);
      expect(precipitation.diagnostics.splashes).toBe(0);
    } finally {
      precipitation.dispose();
      physics.dispose();
    }
    expect(scene.children.length).toBe(0);
  });
});

describe("bounded lightning scheduling", () => {
  it("lets a manual preview flash decay while the simulation is paused", () => {
    const sim = simulation(),
      scene = new Scene(),
      camera = new PerspectiveCamera(),
      lightning = new LightningSystem(scene);
    lightning.reset(sim);
    lightning.trigger(sim, camera, false, true);
    lightning.update(sim, camera, 0, false, true, 0.02);
    expect(lightning.flash).toBeGreaterThan(0);
    lightning.update(sim, camera, 0, false, true, 0.3);
    expect(lightning.flash).toBe(0);
    expect(sim.time).toBe(0);
    lightning.dispose();
  });
  it("deterministically schedules regional strikes and never thunderstorms in freezing snowfall", () => {
    const a = simulation("lightning", 22, 0.95),
      b = simulation("lightning", 22, 0.95),
      cold = simulation("lightning", -25, 0.95);
    let events = 0;
    for (let i = 0; i < 800; i++) {
      const e = a.event(0, 0, i);
      expect(e).toEqual(b.event(0, 0, i));
      expect(cold.event(0, 0, i)).toBeNull();
      if (e) {
        events++;
        expect(e.time).toBeGreaterThan(i * 30);
        expect(e.time).toBeLessThan((i + 1) * 30);
      }
    }
    expect(events).toBeGreaterThan(0);
  });
  it("delays thunder by distance, limits rapid flashes, reuses geometry and honors reduced flashing", () => {
    const scene = new Scene(),
      camera = new PerspectiveCamera(),
      sim = simulation(),
      lightning = new LightningSystem(scene),
      thunder = vi.fn();
    lightning.onThunder = thunder;
    lightning.reset(sim);
    const children = [...scene.children];
    lightning.trigger(sim, camera, false, true);
    lightning.update(sim, camera, 0.01, false, true);
    expect(lightning.flash).toBeGreaterThan(0);
    expect(thunder).not.toHaveBeenCalled();
    lightning.update(sim, camera, 1.2, false, true);
    expect(thunder).toHaveBeenCalledOnce();
    expect(lightning.flash).toBe(0);
    lightning.trigger(sim, camera, false, true, 2);
    lightning.update(sim, camera, 2.01, false, true);
    expect(lightning.flash).toBe(0);
    lightning.trigger(sim, camera, true, true, 10);
    lightning.update(sim, camera, 10.01, true, true);
    expect(lightning.flash).toBe(0);
    expect(scene.children).toEqual(children);
    lightning.update(sim, camera, 11.2, true, true);
    expect(thunder).toHaveBeenCalledTimes(2);
    lightning.dispose();
    expect(scene.children.length).toBe(0);
  });
});

describe("calm new-world weather", () => {
  it("starts dry for different seeds, positions and climates", () => {
    for (const seed of ["alpine-2408", "benek1", "loader-readiness-final"]) {
      for (const temperature of [-12, 20]) {
        const sim = simulation(seed, temperature, 0.95);
        for (const t of [0, 60, 180]) {
          const sample = sim.sample(550, -1200, t);
          expect(sample.precipitation).toBe(0);
          expect(sample.lightning).toBe(0);
          expect(sample.cloud).toBeLessThanOrEqual(0.4);
        }
      }
    }
  });
  it("preserves introduction progress across reloads and reaches normal regional weather", () => {
    const original = simulation();
    original.advance(300);
    const resumed = simulation();
    resumed.restore(original.snapshot(), "weather-fixture", 2);
    resumed.bindClimate(() => ({ temperature: 18, moisture: 0.7 }));
    expect(resumed.sample(100, 500)).toEqual(original.sample(100, 500));
    const legacy = simulation();
    legacy.restore(
      { ...original.snapshot(), calmStart: undefined },
      "weather-fixture",
      2,
    );
    legacy.bindClimate(() => ({ temperature: 18, moisture: 0.7 }));
    expect(resumed.sample(100, 500, 480)).toEqual(legacy.sample(100, 500, 480));
    for (const key of numeric) {
      expect(
        Math.abs(
          resumed.sample(100, 500, 479.9)[key] -
            resumed.sample(100, 500, 480)[key],
        ),
      ).toBeLessThan(0.1);
    }
  });
  it("does not change the weather of existing saves or old saves without weather metadata", () => {
    const legacy = simulation();
    legacy.restore({ version: 1, time: 30 }, "legacy-weather", 2);
    expect(legacy.snapshot().calmStart).toBeUndefined();
    const migrated = simulation();
    migrated.restore(undefined, "legacy-weather", 2, 550);
    expect(migrated.time).toBe(550);
    expect(migrated.snapshot().calmStart).toBeUndefined();
  });
});
