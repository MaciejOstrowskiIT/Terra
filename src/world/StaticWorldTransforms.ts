import type { Object3D } from "three/webgpu";

/** For world-anchored chunk roots only; never use for actors, camera or moving props. */
export function freezeWorldTransforms(root: Object3D): void {
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    object.matrixAutoUpdate = false;
    object.matrixWorldAutoUpdate = false;
  });
}
