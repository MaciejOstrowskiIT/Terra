import type { WebGPURenderer } from "three/webgpu";
import { PerformanceProfiler } from "./PerformanceProfiler";
import { RingBuffer } from "./RingBuffer";

type Method = (...args: unknown[]) => unknown;
type Probe = Record<string, unknown>;
export interface RenderOperation {
  frame: number;
  time: number;
  operation: string;
  duration: number;
  object?: string;
  material?: string;
  geometry?: string;
  category?: string;
  bytes?: number;
}

/** Three r180 adapter. Only installed during detailed capture; never patches node_modules. */
export class RendererDiagnostics {
  readonly slow = new RingBuffer<RenderOperation>(96);
  private undo: (() => void)[] = [];
  private builders = new WeakSet<object>();
  private active = false;
  private current: Probe | null = null;
  constructor(
    private renderer: WebGPURenderer,
    private profiler: PerformanceProfiler,
  ) {}
  private probe(value: unknown): Probe | null {
    return value !== null && typeof value === "object"
      ? (value as Probe)
      : null;
  }
  private enabled(): boolean {
    return (
      this.active &&
      this.profiler.enabled &&
      this.profiler.detailed &&
      this.profiler.recording
    );
  }
  private objectInfo(value: unknown): Partial<RenderOperation> {
    const record = this.probe(value),
      object = this.probe(record?.object) ?? record,
      material = this.probe(record?.material),
      geometry = this.probe(object?.geometry);
    const data = this.probe(object?.userData);
    return {
      object: object
        ? String(object.name || object.type || "Object") +
          " #" +
          String(object.id ?? "?")
        : undefined,
      material: material
        ? String(material.name || material.type || "Material") +
          " #" +
          String(material.id ?? "?")
        : undefined,
      geometry: geometry ? String(geometry.id) : undefined,
      category:
        typeof data?.profileCategory === "string"
          ? data.profileCategory
          : undefined,
    };
  }
  private run(
    name: string,
    fn: () => unknown,
    detail: () => Partial<RenderOperation>,
  ): unknown {
    const p = this.profiler,
      start = p.now(),
      token = p.begin(`render.${name}`);
    p.count(`render.${name}.calls`);
    try {
      return fn();
    } finally {
      const duration = p.now() - start;
      p.end(token);
      if (duration >= 4) {
        const operation = {
          frame: p.nextFrameId,
          time: p.now(),
          operation: name,
          duration,
          ...detail(),
        };
        this.slow.push(operation);
        if (duration >= 16.67)
          p.event(
            `Renderer ${name}: ${duration.toFixed(1)} ms`,
            "spike",
            operation,
          );
      }
    }
  }
  private wrap(
    target: unknown,
    key: string,
    name: string,
    detail?: (receiver: unknown, args: unknown[]) => Partial<RenderOperation>,
  ): void {
    const object = this.probe(target),
      original = object?.[key];
    if (!object || typeof original !== "function") return;
    const owned = Object.hasOwn(object, key),
      self = this;
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      if (!self.enabled()) return (original as Method).apply(this, args);
      return self.run(
        name,
        () => (original as Method).apply(this, args),
        () => (detail ? detail(this, args) : self.objectInfo(self.current)),
      );
    };
    object[key] = wrapped;
    this.undo.push(() => {
      if (object[key] === wrapped) {
        if (owned) object[key] = original;
        else delete object[key];
      }
    });
  }
  install(): void {
    if (this.active) return;
    this.active = true;
    const renderer = this.renderer as unknown as Probe,
      backend = this.probe(renderer.backend);
    if (!backend) return;
    // Keep current render-object identity only on the synchronous stack, not in history.
    const nodes = this.probe(renderer._nodes),
      get = nodes?.getForRender,
      self = this;
    if (nodes && typeof get === "function") {
      const owned = Object.hasOwn(nodes, "getForRender");
      const wrapped = function (this: unknown, ...args: unknown[]): unknown {
        const previous = self.current;
        self.current = self.probe(args[0]);
        try {
          return (get as Method).apply(this, args);
        } finally {
          self.current = previous;
        }
      };
      nodes.getForRender = wrapped;
      this.undo.push(() => {
        if (nodes.getForRender === wrapped) {
          if (owned) nodes.getForRender = get;
          else delete nodes.getForRender;
        }
      });
    }
    const factory = backend.createNodeBuilder;
    if (typeof factory === "function") {
      const owned = Object.hasOwn(backend, "createNodeBuilder");
      const wrapped = function (this: unknown, ...args: unknown[]): unknown {
        const builder = (factory as Method).apply(this, args);
        let owner = self.probe(builder);
        while (owner && !Object.hasOwn(owner, "build"))
          owner = Object.getPrototypeOf(owner) as Probe | null;
        if (owner && !self.builders.has(owner)) {
          self.builders.add(owner);
          self.wrap(owner, "build", "nodes.build", (receiver) =>
            self.objectInfo(receiver),
          );
        }
        return builder;
      };
      backend.createNodeBuilder = wrapped;
      this.undo.push(() => {
        if (backend.createNodeBuilder === wrapped) {
          if (owned) backend.createNodeBuilder = factory;
          else delete backend.createNodeBuilder;
        }
      });
    }
    for (const [method, name] of [
      ["createRenderPipeline", "pipeline.create"],
      ["createProgram", "program.create"],
      ["createBindings", "bindings.create"],
      ["updateBindings", "bindings.recreate"],
      ["beginRender", "pass.begin"],
      ["finishRender", "pass.finish"],
    ] as const)
      this.wrap(backend, method, name, (_receiver, args) =>
        method === "createRenderPipeline"
          ? this.objectInfo(args[0])
          : this.objectInfo(this.current),
      );
    for (const method of [
      "createAttribute",
      "createIndexAttribute",
      "createStorageAttribute",
      "updateAttribute",
    ])
      this.wrap(
        backend,
        method,
        method === "updateAttribute"
          ? "attributes.upload"
          : "attributes.create",
        (_receiver, args) => {
          const attribute = this.probe(args[0]),
            data = this.probe(attribute?.data) ?? attribute,
            array = data?.array as { byteLength?: number } | undefined;
          return { ...this.objectInfo(this.current), bytes: array?.byteLength };
        },
      );
    this.wrap(backend, "updateBinding", "uniforms.upload", (_receiver, args) => {
      const buffer = this.probe(args[0])?.buffer as
        | { byteLength?: number }
        | undefined;
      return { bytes: buffer?.byteLength };
    });
  }
  snapshot(): Record<string, unknown> {
    const renderer = this.renderer as unknown as Probe,
      nodes = this.probe(renderer._nodes),
      pipelines = this.probe(renderer._pipelines),
      programs = this.probe(pipelines?.programs);
    const size = (value: unknown): number | null =>
      value instanceof Map ? value.size : null;
    return {
      adapter: "Three r180",
      enabled: this.enabled(),
      nodeBuilderStates: size(nodes?.nodeBuilderCache),
      pipelines: size(pipelines?.caches),
      vertexPrograms: size(programs?.vertex),
      fragmentPrograms: size(programs?.fragment),
      slowOperations: this.slow.all(),
      notes:
        "Synchronous elapsed time, not GPU execution. Nested operations overlap. Slow operation metadata retains strings only; attribute bytes are source buffer size, not measured transferred bytes. GPU waits/GC/driver scheduling require a browser trace.",
    };
  }
  clear(): void {
    this.slow.clear();
  }
  restore(): void {
    this.active = false;
    for (const fn of this.undo.reverse()) fn();
    this.undo = [];
    this.builders = new WeakSet();
    this.current = null;
  }
  dispose(): void {
    this.restore();
    this.clear();
  }
}
