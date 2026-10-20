import * as THREE from "three/webgpu";
import { profiler } from "../profiling/PerformanceProfiler";

/** Spread first-use TSL graph builds across frames before streamed vegetation is visible. */
export class RenderPreparation {
  private queue = new Set<THREE.InstancedMesh>();
  private inFlight: THREE.InstancedMesh | null = null;
  private epoch = 0;
  private dead = false;
  private frustum = new THREE.Frustum();
  private matrix = new THREE.Matrix4();
  private position = new THREE.Vector3();
  failures = 0;
  constructor(
    private renderer: THREE.WebGPURenderer,
    private scene: THREE.Scene,
    private camera: THREE.Camera,
    readonly enabled = true,
  ) {}
  get pending(): number {
    return this.queue.size + (this.inFlight ? 1 : 0);
  }
  enqueue(root: THREE.Object3D): void {
    if (!this.enabled || this.dead) return;
    root.traverse((object) => {
      const mesh = object as THREE.InstancedMesh;
      if (mesh.isInstancedMesh && mesh.visible && !this.queue.has(mesh)) {
        mesh.visible = false;
        this.queue.add(mesh);
      }
    });
  }
  private attached(mesh: THREE.Object3D): boolean {
    let root: THREE.Object3D = mesh;
    while (root.parent) root = root.parent;
    return root === this.scene;
  }
  update(): void {
    if (this.dead || !this.enabled || this.inFlight || !this.queue.size) return;
    this.camera.updateMatrixWorld();
    this.matrix.multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    );
    this.frustum.setFromProjectionMatrix(
      this.matrix,
      this.renderer.coordinateSystem,
    );
    let selected: THREE.InstancedMesh | null = null,
      best = Infinity;
    for (const mesh of this.queue) {
      if (!this.attached(mesh)) {
        this.queue.delete(mesh);
        continue;
      }
      mesh.getWorldPosition(this.position);
      const score =
        this.position.distanceToSquared(this.camera.position) +
        (this.frustum.intersectsObject(mesh) ? 0 : 1e10);
      if (score < best) {
        best = score;
        selected = mesh;
      }
    }
    if (!selected) return;
    const mesh = selected,
      epoch = this.epoch;
    this.queue.delete(mesh);
    this.inFlight = mesh;
    const cameraMask = this.camera.layers.mask,
      meshMask = mesh.layers.mask,
      cull = mesh.frustumCulled,
      target = this.renderer.getRenderTarget(),
      lights: [THREE.Object3D, number][] = [];
    // Compile the real scene (fog, environment, lights), selecting just one mesh.
    // Compiling a detached mesh against targetScene uses Three's empty sceneRef.
    this.scene.traverseVisible((object) => {
      if ((object as THREE.Light).isLight) {
        lights.push([object, object.layers.mask]);
        object.layers.enable(31);
      }
    });
    this.camera.layers.set(31);
    mesh.layers.enable(31);
    mesh.visible = true;
    mesh.frustumCulled = false;
    let promise: Promise<unknown>;
    try {
      // r180 renders tone-mapped output through this target. Match that context.
      const frameBuffer = (
        this.renderer as unknown as {
          _frameBufferTarget?: THREE.RenderTarget | null;
        }
      )._frameBufferTarget;
      if (frameBuffer) this.renderer.setRenderTarget(frameBuffer);
      promise = profiler.measure("render.preparation", () =>
        this.renderer.compileAsync(this.scene, this.camera),
      );
    } catch (error) {
      promise = Promise.reject(error);
    } finally {
      this.camera.layers.mask = cameraMask;
      mesh.layers.mask = meshMask;
      mesh.frustumCulled = cull;
      mesh.visible = false;
      for (const [light, mask] of lights) light.layers.mask = mask;
      this.renderer.setRenderTarget(target);
    }
    void promise
      .catch((error) => {
        if (epoch === this.epoch && !this.dead) {
          this.failures++;
          profiler.event(
            `Vegetation preparation failed: ${String(error)}`,
            "error",
          );
        }
      })
      .finally(() => {
        if (epoch !== this.epoch || this.dead) return;
        if (this.attached(mesh)) mesh.visible = true;
        this.inFlight = null;
      });
  }
  clear(): void {
    this.epoch++;
    for (const mesh of this.queue) if (this.attached(mesh)) mesh.visible = true;
    this.queue.clear();
    if (this.inFlight && this.attached(this.inFlight))
      this.inFlight.visible = true;
    this.inFlight = null;
  }
  dispose(): void {
    this.clear();
    this.dead = true;
  }
}
