import * as THREE from "three/webgpu";
import type { World } from "../../world/World";

export function estimateWorldBuffers(world: World): number {
    const buffers = new Set<ArrayBufferLike>();
    let size = 0;
    const add = (array: ArrayBufferView) => {
      if (!buffers.has(array.buffer)) {
        buffers.add(array.buffer);
        size += array.buffer.byteLength;
      }
    };
    const visit = (object: THREE.Object3D) => {
      if (object instanceof THREE.Mesh) {
        for (const attribute of Object.values(
          object.geometry.attributes,
        ) as THREE.BufferAttribute[])
          if ("array" in attribute) add(attribute.array);
        if (object.geometry.index) add(object.geometry.index.array);
        if (object instanceof THREE.InstancedMesh) {
          add(object.instanceMatrix.array);
          if (object.instanceColor) add(object.instanceColor.array);
        }
      }
    };
    for (const chunk of world.chunks.chunks.values()) {
      chunk.group.traverse(visit);
      add(chunk.data.positions);
      add(chunk.data.normals);
      add(chunk.data.colors);
      add(chunk.data.indices);
    }
    for (const chunk of world.chunks.distantChunks.values())
      chunk.mesh.traverse(visit);
    return size;
}
