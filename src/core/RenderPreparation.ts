import * as THREE from "three/webgpu";
import { profiler } from "../profiling/PerformanceProfiler";
import type { StreamingBudget } from "./StreamingBudget";

/** Spread first-use TSL graph builds across frames before streamed vegetation is visible. */
export class RenderPreparation {
  private queue = new Map<THREE.InstancedMesh, number>();
  private inFlight: { mesh: THREE.InstancedMesh; lease: number } | null = null;
  private prepared = new WeakMap<THREE.InstancedMesh, string>();
  readonly stats = { compiled: 0, reused: 0 };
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
    public streamingBudget?: StreamingBudget,
  ) {}
  get pending(): number {
    return this.queue.size + (this.inFlight ? 1 : 0);
  }
  enqueue(root: THREE.Object3D): void {
    if (!this.enabled || this.dead) return;
    root.traverse((object) => {
      const mesh = object as THREE.InstancedMesh;
      if (mesh.isInstancedMesh && mesh.visible && !this.queue.has(mesh)) {
        if (this.prepared.get(mesh) === this.signature(mesh)) {
          this.stats.reused++;
          return;
        }
        mesh.visible = false;
        this.queue.set(mesh, Number(mesh.userData.vegetationLease ?? 0));
      }
    });
  }
  private signature(mesh: THREE.InstancedMesh): string {
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    return `${mesh.geometry.id}:${materials.map((m) => `${m.uuid}/${m.version}`).join(",")}:${this.scene.fog?.constructor.name ?? "none"}:${this.scene.environment?.id ?? 0}`;
  }
  private attached(mesh: THREE.Object3D): boolean {
    let root: THREE.Object3D = mesh;
    while (root.parent) root = root.parent;
    return root === this.scene;
  }
  update(): void {
    profiler.setCounter("render.preparation.compiled", this.stats.compiled);
    profiler.setCounter("render.preparation.reused", this.stats.reused);
    if (this.dead || !this.enabled || this.inFlight || !this.queue.size) return;
    if (this.streamingBudget && !this.streamingBudget.permit("preparation"))
      return;
    const startedAt = performance.now();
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
    for (const [mesh, lease] of this.queue) {
      if (
        !this.attached(mesh) ||
        Number(mesh.userData.vegetationLease ?? 0) !== lease
      ) {
        this.queue.delete(mesh);
        continue;
      }
      if (this.prepared.get(mesh) === this.signature(mesh)) {
        this.queue.delete(mesh);
        mesh.visible = true;
        this.stats.reused++;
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
    if (!selected) { this.streamingBudget?.charge(startedAt); return; }
    const mesh = selected,
      epoch = this.epoch,
      lease = this.queue.get(mesh)!,
      signature = this.signature(mesh);
    this.queue.delete(mesh);
    const job = { mesh, lease };
    this.inFlight = job;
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
      this.streamingBudget?.charge(startedAt);
      this.streamingBudget?.report();
    }
    void promise
      .then(() => {
        if (epoch === this.epoch && !this.dead) {
          this.prepared.set(mesh, signature);
          this.stats.compiled++;
        }
      })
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
        if (
          this.attached(mesh) &&
          Number(mesh.userData.vegetationLease ?? 0) === lease
        )
          mesh.visible = true;
        if (this.inFlight === job) this.inFlight = null;
      });
  }
  clear(): void {
    this.epoch++;
    for (const [mesh, lease] of this.queue)
      if (
        this.attached(mesh) &&
        Number(mesh.userData.vegetationLease ?? 0) === lease
      )
        mesh.visible = true;
    this.queue.clear();
    if (
      this.inFlight &&
      this.attached(this.inFlight.mesh) &&
      Number(this.inFlight.mesh.userData.vegetationLease ?? 0) ===
        this.inFlight.lease
    )
      this.inFlight.mesh.visible = true;
    this.inFlight = null;
  }
  dispose(): void {
    this.clear();
    this.dead = true;
  }
}
