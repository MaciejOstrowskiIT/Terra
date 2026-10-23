import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { createBowModel } from "../src/equipment/held-items/models/BowModel";
import { HeldItemGeometry } from "../src/equipment/held-items/HeldItemGeometry";
import { createHeldItemMaterials } from "../src/equipment/held-items/HeldItemMaterials";
import { HeldItemRenderer } from "../src/equipment/HeldItemRenderer";
import { EquipmentService } from "../src/equipment/EquipmentService";
import {
  WorldMutationStore,
  IndexedDBMutationRepository,
} from "../src/persistence/WorldMutationStore";

it("keeps the nock, both string segments and the shaft joined throughout the draw", () => {
  const geometry = new HeldItemGeometry(),
    materials = createHeldItemMaterials();
  const model = createBowModel(geometry, materials);
  try {
    for (const draw of [-1, 0, 0.25, 0.5, 0.75, 1, 2]) {
      model.update!({
        dt: 1 / 60,
        elapsed: 1,
        draw,
        drawing: true,
        fishingCharge: 0,
        fishingReel: false,
      });
      model.group.updateMatrixWorld(true);
      const arrow = model.group.getObjectByName("nocked-arrow")!;
      const nock = arrow.getWorldPosition(new THREE.Vector3());
      for (const name of ["bow-string-upper", "bow-string-lower"]) {
        const endpoint = model.group
          .getObjectByName(name)!
          .localToWorld(new THREE.Vector3(0, 0.5, 0));
        expect(endpoint.distanceTo(nock)).toBeLessThan(1e-6);
      }
      const shaftEnd = model.group
        .getObjectByName("arrow-shaft")!
        .localToWorld(new THREE.Vector3(0, 0.36, 0));
      expect(shaftEnd.distanceTo(nock)).toBeLessThan(1e-6);
      const head = model.group.getObjectByName("arrow-head")!;
      expect(head.position.x).toBe(0);
      expect(head.position.y).toBe(0);
      expect(head.position.z).toBeLessThan(-0.72);
    }
    model.update!({
      dt: 0,
      elapsed: 1,
      draw: 0,
      drawing: false,
      fishingCharge: 0,
      fishingReel: false,
    });
    expect(model.group.getObjectByName("nocked-arrow")!.visible).toBe(false);
  } finally {
    geometry.dispose();
    for (const material of Object.values(materials)) material.dispose();
  }
});

it.each([16 / 9, 4 / 3, 21 / 9, 390 / 844])(
  "leaves the central sight line clear at aspect %s",
  async (aspect) => {
    const store = new WorldMutationStore(
      await IndexedDBMutationRepository.open(`bow-${crypto.randomUUID()}`),
      60000,
    );
    await store.loadSeed("bow-presentation");
    store.inventory.add("wooden-bow", 1);
    store.inventory.move(0, 30);
    const camera = new THREE.PerspectiveCamera(75, aspect, 0.05, 1000);
    const renderer = new HeldItemRenderer(
      new EquipmentService(store),
      camera,
      new THREE.Scene(),
    );
    try {
      for (const draw of [0, 0.5, 1]) {
        const animation = {
          phase: "drawing" as const,
          progress: draw,
          draw,
          blocking: false,
          hit: 0,
          style: "bow" as const,
        };
        renderer.update(0.2, 0, true, animation);
        renderer.update(0.2, 0, true, animation);
        camera.updateMatrixWorld(true);
        const bow = renderer.root.getObjectByName("bow")!;
        bow.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const position = o.geometry.getAttribute("position");
          for (let i = 0; i < position.count; i++) {
            const vertex = new THREE.Vector3()
              .fromBufferAttribute(position, i)
              .applyMatrix4(o.matrixWorld)
              .project(camera);
            expect(vertex.x).toBeGreaterThan(0.08);
            expect(vertex.z).toBeLessThan(1);
          }
        });
      }
    } finally {
      renderer.dispose();
      store.dispose();
    }
  },
);
