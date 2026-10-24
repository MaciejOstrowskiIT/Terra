import * as THREE from "three/webgpu";
import { installPendingPipelineGuard } from "./PendingPipelineGuard";

export async function createRenderer(
  canvas: HTMLCanvasElement,
): Promise<THREE.WebGPURenderer> {
  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    // First-person near plane (6 cm) + 24 km far plane loses coastal depth
    // precision with a conventional buffer. Use the same depth mapping for
    // terrain, ocean and props; changing only the water material cannot fix it.
    logarithmicDepthBuffer: true,
    forceWebGL:
      new URLSearchParams(location.search).get("renderer") === "webgl",
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.info.autoReset = false;
  await renderer.init(); // Automatically selects WebGL 2 when WebGPU is unavailable.
  installPendingPipelineGuard(renderer);
  return renderer;
}
