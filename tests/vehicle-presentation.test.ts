import { afterEach, beforeEach, expect, it } from "vitest";
import { PerspectiveCamera, Scene, Mesh } from "three/webgpu";
import { PhysicsWorld } from "../src/physics/PhysicsWorld";
import { InteractionSystem } from "../src/interaction/InteractionSystem";
import { VehicleStore } from "../src/vehicles/VehicleStore";
import { VehicleWorld } from "../src/vehicles/VehicleWorld";
import { vehicleGeometry } from "../src/vehicles/VehicleModels";

let physics: PhysicsWorld,
  store: VehicleStore,
  scene: Scene,
  camera: PerspectiveCamera,
  world: VehicleWorld;
beforeEach(async () => {
  physics = await PhysicsWorld.create();
  store = new VehicleStore();
  scene = new Scene();
  camera = new PerspectiveCamera();
  store.restore(
    {
      version: 1,
      records: [
        {
          id: "b1:ride:1",
          definition: "bicycle",
          position: [0, 1, 0],
          yaw: 0,
          velocity: [0, 0, -6],
          health: 250,
          owner: "local",
        },
      ],
    },
    "ride",
  );
  world = new VehicleWorld(
    scene,
    store,
    physics,
    new InteractionSystem(physics, camera),
    () => {},
    true,
  );
});
afterEach(() => {
  world.dispose();
  physics.dispose();
});

it.each([120, 144, 240])(
  "keeps the model aligned with the interpolated rider at %i FPS / 60 Hz physics",
  (fps) => {
    const p = store.records.get("b1:ride:1")!;
    let accumulator = 0,
      previous = 0;
    const errors: number[] = [];
    for (let frame = 0; frame < fps; frame++) {
      accumulator += 1 / fps;
      while (accumulator + 1e-10 >= 1 / 60) {
        previous = p.position[2];
        store.capturePrevious(p);
        p.position[2] -= 6 / 60;
        accumulator -= 1 / 60;
      }
      const alpha = Math.max(0, accumulator * 60);
      camera.position.z = previous + (p.position[2] - previous) * alpha + 4;
      world.update(1 / fps, camera, alpha);
      const mesh = scene.children.find((o) => o.name === "Bicycle") as Mesh;
      errors.push(mesh.position.z - (camera.position.z - 4));
    }
    expect(Math.max(...errors) - Math.min(...errors)).toBeLessThan(0.00001);
  },
);

it("does not blink steering lean on frames between physics steps", () => {
  const p = store.records.get("b1:ride:1")!;
  let accumulator = 0;
  const lean: number[] = [];
  for (let frame = 0; frame < 240; frame++) {
    accumulator += 1 / 240;
    while (accumulator + 1e-10 >= 1 / 60) {
      store.capturePrevious(p);
      p.yaw += 1 / 60;
      accumulator -= 1 / 60;
    }
    world.update(1 / 240, camera, Math.max(0, accumulator * 60));
    if (frame > 120)
      lean.push(
        (scene.children.find((o) => o.name === "Bicycle") as Mesh).rotation.z,
      );
  }
  expect(Math.max(...lean.map(Math.abs))).toBeGreaterThan(0.06);
  expect(
    Math.max(...lean.slice(1).map((v, i) => Math.abs(v - lean[i]))),
  ).toBeLessThan(0.002);
});

it("smooths remote pitch/roll instead of snapping to every network packet", () => {
  world.dispose();
  world = new VehicleWorld(
    scene,
    store,
    physics,
    new InteractionSystem(physics, camera),
    () => {},
    false,
  );
  world.update(1 / 240, camera);
  const p = store.records.get("b1:ride:1")!;
  p.pitch = 0.6;
  p.roll = 0.2;
  world.update(1 / 240, camera);
  const mesh = scene.children.find((o) => o.name === "Bicycle") as Mesh;
  expect(mesh.rotation.x).toBeGreaterThan(0);
  expect(mesh.rotation.x).toBeLessThan(0.05);
  expect(mesh.rotation.z).toBeGreaterThan(0);
  expect(mesh.rotation.z).toBeLessThan(0.05);
  for (let frame = 0; frame < 120; frame++) world.update(1 / 240, camera);
  expect(mesh.rotation.x).toBeCloseTo(0.6, 2);
  expect(mesh.rotation.z).toBeCloseTo(0.2, 2);
});

it("reuses bounded transient history and clears it when restoring a world", () => {
  const p = store.records.get("b1:ride:1")!;
  store.capturePrevious(p);
  const pose = store.previousPoses.get(p.id);
  for (let i = 0; i < 100; i++) {
    p.position[2] -= 0.1;
    store.capturePrevious(p);
  }
  expect(store.previousPoses.get(p.id)).toBe(pose);
  const saved = store.snapshot();
  expect(Object.keys(saved).sort()).toEqual(["records", "version"]);
  store.restore(saved, "ride");
  expect(store.previousPoses.size).toBe(0);
});

it.each([60, 144])(
  "animates helicopter rotors independently at %i FPS",
  (fps) => {
    const record = store.records.get("b1:ride:1")!;
    record.definition = "helicopter";
    record.velocity = [0, 0, 0];
    record.yaw = 0.7;
    for (let frame = 0; frame < fps; frame++) world.update(1 / fps, camera);
    const body = scene.children.find(
      (object) => object.name === "Light Helicopter",
    ) as Mesh;
    const main = body.getObjectByName("main-rotor") as Mesh;
    const tail = body.getObjectByName("tail-rotor") as Mesh;
    expect(body.rotation.y).toBeCloseTo(0.7, 8);
    expect(main.rotation.y).toBeCloseTo(32 % (Math.PI * 2), 8);
    expect(tail.rotation.x).toBeCloseTo(48 % (Math.PI * 2), 8);
    expect(main.position.toArray()).toEqual([0, 1.42, -0.1]);
    expect(tail.position.toArray()).toEqual([0.2, 0.37, 3.3]);
    // Placement previews keep the complete static silhouette, with no duplicate blades in-world.
    const preview = vehicleGeometry("helicopter");
    expect(
      body.geometry.getAttribute("position").count +
        main.geometry.getAttribute("position").count +
        tail.geometry.getAttribute("position").count,
    ).toBe(preview.getAttribute("position").count);
    preview.dispose();
    const geometry = main.geometry;
    let disposals = 0;
    geometry.addEventListener("dispose", () => disposals++);
    store.records.set("second-helicopter", {
      ...record,
      id: "second-helicopter",
    });
    world.update(1 / fps, camera);
    const second = scene.children.filter(
      (object) => object.name === "Light Helicopter",
    )[1];
    expect((second.getObjectByName("main-rotor") as Mesh).geometry).toBe(
      geometry,
    );
    camera.position.x = 1000;
    world.update(1 / fps, camera);
    expect(scene.children).toHaveLength(0);
    expect(disposals).toBe(0);
    // Cached part geometry is released once when the presentation system is disposed.
    world.dispose();
    expect(disposals).toBe(1);
  },
);
