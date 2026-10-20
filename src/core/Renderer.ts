import * as THREE from "three/webgpu";

export async function createRenderer(
  canvas: HTMLCanvasElement,
): Promise<THREE.WebGPURenderer> {
  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    forceWebGL:
      new URLSearchParams(location.search).get("renderer") === "webgl",
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.info.autoReset = false;
  await renderer.init(); // Automatically selects WebGL 2 when WebGPU is unavailable.
  return renderer;
}
