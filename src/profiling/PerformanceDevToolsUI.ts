import "./profiler.css";
import type { EngineProfiler } from "./EngineProfiler";
import RAPIER from "@dimforge/rapier3d-compat";
import { isolationFeatures } from "./IsolationController";
import { distribution } from "./RingBuffer";
import type { FrameSample, PerformanceProfiler } from "./PerformanceProfiler";
import { networkReport } from "../network/NetworkDiagnostics";
import { progressionReport } from "../progression/ProgressionDiagnostics";
import { telemetryNumber as n } from "./TelemetryFormat";
const tabs = [
  "Overview",
  "Timeline",
  "CPU",
  "GPU",
  "Scene",
  "Chunks",
  "Physics",
  "AI",
  "Effects",
  "Memory",
  "Recording",
  "Network",
  "Progression",
] as const;
const esc = (v: unknown) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const ms = (v: number | null | undefined) => `${n(v)}${v == null ? "" : " ms"}`;
const mib = (v: number | null | undefined) =>
  v == null ? "N/A" : `${n(v / 1048576)} MiB`;
const table = (headers: string[], rows: (string | number)[][]) =>
  `<div class="prof-table-wrap"><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const stat = (label: string, value: string, note = "") =>
  `<article class="prof-stat" title="${esc(note)}"><small>${esc(label)}</small><strong>${esc(value)}</strong>${note ? `<span>${esc(note)}</span>` : ""}</article>`;
export class PerformanceDevToolsUI {
  private root = document.createElement("section");
  private hud = document.createElement("aside");
  private abort = new AbortController();
  private tab: (typeof tabs)[number] = "Overview";
  private search = "";
  private sort = "triangles";
  private window = 30;
  private selectedFrame: number | null = null;
  private chartFrames: FrameSample[] = [];
  private expanded = new Set<string>();
  private body: HTMLElement;
  private canvas: HTMLCanvasElement;
  private selectedObject: number | null = null;
  private cpuBody: HTMLTableSectionElement | null = null;
  private cpuRows = new Map<string, HTMLTableRowElement>();
  constructor(private host: EngineProfiler) {
    this.root.id = "performance-devtools";
    this.root.setAttribute("aria-label", "Game Performance DevTools");
    this.root.hidden = true;
    this.root.innerHTML = `<header class="prof-header"><div><span>TERRA / DIAGNOSTICS</span><h2>Performance DevTools</h2></div><div><button data-action="dock">Dock / float</button><button data-action="close" aria-label="Close Performance DevTools">Close · F10</button></div></header><nav role="tablist" aria-label="Performance sections">${tabs.map((t) => `<button role="tab" data-tab="${t}">${t}</button>`).join("")}</nav><div class="prof-toolbar"><input aria-label="Search profiler" placeholder="Search object, system, species or ID…"><select aria-label="Sort cost table"><option value="triangles">Triangles ↓</option><option value="hierarchy">Scene hierarchy</option><option value="geometryBytes">Memory estimate ↓</option><option value="instances">Instances ↓</option><option value="shadow">Shadow casters ↓</option><option value="cpu">Measured group CPU ↓</option></select><label>Window <select aria-label="Timeline duration"><option>10</option><option selected>30</option><option>60</option></select> s</label><button data-action="pause">Pause capture</button><button data-action="clear">Clear</button><button data-action="json">JSON ↓</button><button data-action="csv">CSV ↓</button></div><p class="prof-status"></p><canvas width="1200" height="150" aria-label="Frame time timeline" tabindex="0"></canvas><main></main><footer>F9 HUD · F10 tools · CPU zones are inclusive/nested · Static costs are estimates · Reports stay local</footer>`;
    this.hud.id = "performance-hud";
    this.hud.hidden = true;
    this.hud.setAttribute("aria-label", "Live performance HUD");
    document.body.append(this.root, this.hud);
    this.body = this.root.querySelector("main")!;
    this.canvas = this.root.querySelector("canvas")!;
    const signal = this.abort.signal;
    this.root.addEventListener(
      "click",
      (event) => {
        const button = (event.target as HTMLElement).closest<HTMLElement>(
          "button",
        );
        if (!button) return;
        const action = button.dataset.action;
        if (button.dataset.tab) {
          this.tab = button.dataset.tab as typeof this.tab;
          this.sync();
          this.update();
          return;
        }
        if (button.dataset.object) {
          this.selectedObject = Number(button.dataset.object);
          host.inspector.select(this.selectedObject);
          this.update();
          return;
        }
        if (button.dataset.category) {
          const c = decodeURIComponent(button.dataset.category);
          if (this.expanded.has(c)) this.expanded.delete(c);
          else this.expanded.add(c);
          this.update();
          return;
        }
        if (action === "close") host.togglePanel();
        if (action === "dock") this.root.classList.toggle("prof-floating");
        if (action === "pause") {
          host.core.recording = !host.core.recording;
          this.sync();
        }
        if (action === "clear") host.clearRecording();
        if (action === "json" || action === "csv")
          host.recorder.download(action);
        if (action === "start") host.startRecording();
        if (action === "stop") host.stopRecording();
        if (action === "ab") {
          const feature = (
            this.body.querySelector("[name=ab-feature]") as HTMLSelectElement
          ).value;
          host.comparison.duration =
            Number(
              (
                this.body.querySelector(
                  "[name=ab-duration]",
                ) as HTMLInputElement
              ).value,
            ) || 8;
          host.comparison.duration = Math.max(
            3,
            Math.min(30, host.comparison.duration),
          );
          host.startComparison(feature);
        }
        if (action === "cancel-ab") host.cancelComparison();
        if (action === "refresh") {
          host.inspector.refresh(performance.now(), true);
          this.update();
        }
        if (action === "memory-mark")
          host.core.event("Memory checkpoint (manual)", "resource", {
            position: host.bindings.camera.position.toArray(),
            memory: host.memory.at(host.memory.size - 1),
          });
        if (action === "reset-isolation") host.isolation.restore([]);
      },
      { signal },
    );
    this.root.addEventListener(
      "input",
      (event) => {
        const input = event.target as HTMLInputElement;
        if (input.getAttribute("aria-label") === "Search profiler") {
          this.search = input.value.toLowerCase();
          this.update();
        }
        if (input.dataset.threshold) {
          const key = input.dataset
            .threshold as keyof typeof host.core.thresholds;
          const value = Number(input.value);
          if (Number.isFinite(value) && value > 0)
            host.core.thresholds[key] = value;
        }
      },
      { signal },
    );
    this.root.addEventListener(
      "change",
      (event) => {
        const input = event.target as HTMLInputElement;
        if (input.getAttribute("aria-label") === "Sort cost table") {
          this.sort = input.value;
          this.update();
        }
        if (input.getAttribute("aria-label") === "Timeline duration")
          this.window = Number(input.value);
        if (input.dataset.isolation && host.comparison.phase === "idle")
          host.isolation.set(input.dataset.isolation, input.checked);
        if (input.name === "continue-simulation")
          host.continueSimulation = input.checked;
        if (input.name === "physics-debug")
          host.bindings.physicsDebug.enabled = input.checked;
        if (input.name === "chunk-debug") host.chunkView.mode = input.value;
        if (input.name === "ab-path") host.comparison.path = input.checked;
      },
      { signal },
    );
    this.canvas.addEventListener(
      "click",
      (event) => {
        const rect = this.canvas.getBoundingClientRect(),
          columns = Math.min(this.canvas.width, this.chartFrames.length),
          column = Math.max(
            0,
            Math.min(
              columns - 1,
              Math.floor(((event.clientX - rect.left) / rect.width) * columns),
            ),
          ),
          start = columns
            ? Math.floor((column * this.chartFrames.length) / columns)
            : 0,
          end = columns
            ? Math.floor(((column + 1) * this.chartFrames.length) / columns)
            : 0;
        let worst: FrameSample | undefined;
        for (let i = start; i < end; i++) {
          const frame = this.chartFrames[i];
          if (!worst || frame.interval > worst.interval) worst = frame;
        }
        this.selectedFrame = worst?.id ?? null;
        this.update();
      },
      { signal },
    );
    this.hud.addEventListener(
      "click",
      () => {
        if (!host.panel) host.togglePanel();
      },
      { signal },
    );
  }
  sync(): void {
    this.root.hidden = !this.host.panel;
    this.hud.hidden = !this.host.hud;
    for (const tab of this.root.querySelectorAll<HTMLElement>("[data-tab]"))
      tab.setAttribute("aria-selected", String(tab.dataset.tab === this.tab));
    this.root.querySelector("[data-action=pause]")!.textContent = this.host.core
      .recording
      ? "Pause capture"
      : "Resume capture";
  }
  progressOnly(): void {
    this.root.querySelector(".prof-status")!.textContent =
      `CONTROLLED A/B · ${this.host.comparison.progress} · baseline profiler disabled; only experiment sampler is active`;
  }
  update(): void {
    const h = this.host,
      p = h.core,
      frames = p.frameWindow(this.window),
      last = p.frames.at(p.frames.size - 1),
      s = distribution(frames.map((f) => f.interval)),
      r = h.render.snapshot();
    this.hud.dataset.budget =
      last && last.interval > p.thresholds.severe
        ? "severe"
        : last && last.interval > p.thresholds.frame
          ? "over"
          : "ok";
    if (h.hud)
      this.hud.innerHTML = `<button data-open-profiler>DEVTOOLS · F10</button><b>${n(last ? 1000 / last.interval : 0, 0)} FPS</b><span>avg ${n(s.fps, 0)} · 1% low ${n(s.low1, 0)}</span><span>interval ${ms(last?.interval)} · avg ${ms(s.average)} · max ${ms(s.max)}</span><span>CPU ${ms(last?.cpu)} · GPU ${ms(r.gpu)} (sampled)</span><span>${n(r.draws, 0)} draws · ${n(r.triangles, 0)} tris</span><span>${n(h.inspector.rows.length, 0)} cached scene objects · ${last?.chunks ?? 0} chunks · heap ${mib(last?.heap)}</span>`;
    if (!h.panel) return;
    this.root.querySelector(".prof-status")!.textContent =
      `${p.recording ? "LIVE" : "CAPTURE PAUSED"} · ${r.backend} · ${frames.length} retained frames · p95 ${ms(s.p95)} · p99 ${ms(s.p99)} · ${h.comparison.progress} · ${h.simulationActive ? "world simulation running, player idle" : "world simulation paused in tools"}`;
    this.canvas.hidden = !["Overview", "Timeline", "Memory"].includes(this.tab);
    if (!this.canvas.hidden) {
      if (this.tab === "Memory") this.drawMemoryChart();
      else this.drawChart(frames);
    }
    // Preserve focused editors while telemetry is refreshed at 4 Hz.
    if (
      this.body.contains(document.activeElement) &&
      ["INPUT", "SELECT"].includes(document.activeElement?.tagName ?? "")
    )
      return;
    if (this.tab === "CPU") {
      this.updateCPU(
        p
          .zoneStats()
          .filter(
            (zone) =>
              !this.search || zone.name.toLowerCase().includes(this.search),
          ),
      );
      return;
    }
    const key = (element: Element) =>
      `${element.tagName}:${element.getAttribute("data-action") ?? element.getAttribute("data-object") ?? element.getAttribute("data-category") ?? element.getAttribute("data-isolation") ?? element.getAttribute("data-threshold") ?? element.getAttribute("name") ?? element.textContent}`;
    const controls = new Map(
      [...this.body.querySelectorAll("button,input,select,summary")].map(
        (element) => [key(element), element],
      ),
    );
    const opened = new Set(
      [...this.body.querySelectorAll("details[open]")].map(
        (element) => element.querySelector("summary")?.textContent,
      ),
    );
    const scroll = [
      ...this.body.querySelectorAll<HTMLElement>(".prof-table-wrap,pre"),
    ].map((element) => ({ top: element.scrollTop, left: element.scrollLeft }));
    const match = (...values: unknown[]) =>
      !this.search ||
      values.some((v) => String(v).toLowerCase().includes(this.search));
    // Only these tabs display CPU distributions. Other tabs must not sort every
    // zone's sample ring just to discard the results.
    const systems = [
        "Overview",
        "CPU",
        "Scene",
        "Physics",
        "AI",
        "Effects",
      ].includes(this.tab)
        ? p.zoneStats()
        : [],
      zones = systems.filter((z) => match(z.name));
    const isolates = `<details><summary>Temporary isolation · visuals retain colliders</summary><div class="prof-isolation">${Object.entries(
      isolationFeatures,
    )
      .map(
        ([id, label]) =>
          `<label><input type="checkbox" data-isolation="${id}" ${h.isolation.hidden.has(id) ? "checked" : ""} ${h.comparison.phase !== "idle" ? "disabled" : ""}> ${esc(label)}</label>`,
      )
      .join(
        "",
      )}</div><button data-action="reset-isolation">Restore all visuals</button><p>Postprocessing / POI decorations: N/A — no corresponding manager. Rain/snow use one mixed particle batch. AI toggle pauses navigation and movement simulation separately.</p></details>`;
    if (this.tab === "Progression") {
      this.body.innerHTML = `<pre>${esc(progressionReport())}</pre><p>XP is awarded by committed domain actions. Event history is bounded to 64 entries. K opens the progression panel; development builds expose local-only testing controls there.</p>`;
    } else if (this.tab === "Network") {
      this.body.innerHTML = `<pre>${esc(networkReport())}</pre><p>Encoded Colyseus payloads exclude WebSocket/TLS/TCP framing. Schema timing includes encoding and enqueue; DB latency is N/A on ephemeral storage. Network simulation is available only in development multiplayer. WebSocket/TCP is reliable and ordered; simulated input omission is application-message loss, not UDP packet loss.</p>`;
    } else if (this.tab === "Overview") {
      const warnings: string[] = [];
      if (s.max > p.thresholds.severe)
        warnings.push(
          "Slow frame in this window: max " +
            ms(s.max) +
            ". Inspect nearby Timeline frames even when average FPS is high.",
        );
      if (s.average > p.thresholds.frame)
        warnings.push(
          "Frame interval exceeds budget: compare CPU callback with sampled GPU passes; inspect Timeline spikes.",
        );
      if (r.draws > p.thresholds.draws)
        warnings.push(
          "Draw calls exceed investigation hint: inspect batching/Scene. This is not a hardware limit.",
        );
      if (r.triangles > p.thresholds.triangles)
        warnings.push(
          "Triangle count exceeds configured hint: rank terrain/instances in Scene.",
        );
      const ai = systems.find((z) => z.name === "wildlife.simulation");
      if (ai && ai.average > p.thresholds.ai)
        warnings.push(
          "Measured wildlife simulation exceeds its CPU budget: inspect AI/navigation/query zones.",
        );
      if (
        r.gpu !== null &&
        last &&
        r.gpu > p.thresholds.frame &&
        last.cpu < p.thresholds.frame
      )
        warnings.push(
          "Sampled GPU passes exceed budget while CPU callback is lower: use visual isolation to investigate resolution, transparency and lights.",
        );
      this.body.innerHTML = `<div class="prof-stats">${stat("Average FPS", n(s.fps, 0), "1000 / mean frame interval")}${stat("1% low FPS", n(s.low1, 0), "Reciprocal of mean slowest 1% intervals")}${stat("CPU callback", ms(last?.cpu), "Entire measured frame callback; zones overlap")}${stat("GPU sampled passes", ms(r.gpu), r.gpuReason)}${stat("Draw calls", n(r.draws, 0))}${stat("Rendered triangles", n(r.triangles, 0))}</div><h3>Investigation hints</h3><p>${warnings.length ? warnings.map(esc).join("<br>") : "No configured budget warning in the current window. Capture gameplay movement before drawing conclusions."}</p>${isolates}<h3>A/B comparison</h3><p>Fixed camera and resolution; world simulation pauses. Two 2 s warmups; waits for streaming to settle. Result is an observed correlation.</p><div class="prof-ab"><select name="ab-feature" aria-label="A/B feature">${Object.entries(
        isolationFeatures,
      )
        .filter(([id]) => id !== "wildlifeAI")
        .map(([id, label]) => `<option value="${id}">${esc(label)}</option>`)
        .join(
          "",
        )}<option value="profiler-overhead">Profiler overhead: off vs detailed</option></select><input name="ab-duration" type="number" min="3" max="30" value="${h.comparison.duration}" aria-label="A/B duration in seconds"><button data-action="ab" ${h.comparison.phase !== "idle" ? "disabled" : ""}>Run A/B</button><button data-action="cancel-ab">Cancel / restore</button><label><input name="ab-path" type="checkbox" ${h.comparison.path ? "checked" : ""}> Repeatable yaw sweep</label></div><pre>${esc(h.comparison.error || h.comparison.result ? JSON.stringify(h.comparison.result ?? h.comparison.error, null, 2) : "No comparison yet.")}</pre><details><summary>Warning thresholds</summary>${Object.entries(
        p.thresholds,
      )
        .map(
          ([key, v]) =>
            `<label>${key} <input type="number" data-threshold="${key}" value="${v}" min="0.1"></label>`,
        )
        .join(
          "",
        )}</details><label><input name="continue-simulation" type="checkbox" ${h.continueSimulation ? "checked" : ""}> Continue world simulation while tools are open (player idle)</label>`;
    } else if (this.tab === "Timeline") {
      const selected =
        p.frames.all().find((f) => f.id === this.selectedFrame) ?? last;
      this.body.innerHTML = `<p>Select a frame in the chart. Yellow &gt;16.67 ms; red &gt;33.33 ms. Timeline uses raw intervals, not capped simulation deltas. 16384-frame cap may shorten high-FPS windows.</p><h3>Captured frame ${selected?.id ?? "—"}</h3><pre>${esc(JSON.stringify(selected, null, 2))}</pre><h3>Stutter / task events</h3>${table(
        ["Time ms", "Event", "Evidence"],
        p.events
          .all()
          .slice(-40)
          .reverse()
          .map((e) => [n(e.time), esc(e.message), esc(e.kind)]),
      )}`;
    } else if (this.tab === "GPU")
      this.body.innerHTML = `<div class="prof-stats">${stat("Backend", r.backend)}${stat("Sampled GPU render passes", ms(r.gpu), r.gpuReason)}${stat("CPU render submission", ms(last?.zones["render.submit"]), "Not GPU execution time")}${stat("Draw calls", n(r.draws, 0))}${stat("Render calls", n(r.renderCalls, 0), "Common renderer Info: not a hardware render-pass count")}${stat("Compute calls", n(r.computeCalls, 0), "Dispatch workgroup counts: N/A")}${stat("Physical canvas", `${r.width} × ${r.height}`)}${stat("Pixel ratio", n(r.pixelRatio))}${stat("Shadow map", String(r.shadows))}</div><p>Hardware render-pass count, buffer allocation count and exact VRAM: N/A; Three r180 common Info does not expose them. No postprocessing pipeline exists. Timestamp reads run at most 4 Hz, one pending promise; timers are off outside detailed capture.</p>${this.rendererDetails()}`;
    else if (this.tab === "Scene") {
      const groupCPU = (category: string) =>
        systems.find(
          (z) =>
            z.name ===
            (
              {
                Terrain: "terrain.streaming",
                Vegetation: "chunks.attach",
                Wildlife: "wildlife.streaming.animation",
                Weather: "weather.update",
                Buildings: "buildings.update",
                Caves: "caves.streaming",
              } as Record<string, string>
            )[category],
        )?.average;
      const groups = [...h.inspector.groups]
        .filter((g) => match(g.name))
        .sort((a, b) =>
          this.sort === "cpu"
            ? (groupCPU(b.name) ?? 0) - (groupCPU(a.name) ?? 0)
            : Number(b[this.sort as keyof typeof b] ?? 0) -
              Number(a[this.sort as keyof typeof a] ?? 0),
        );
      const objects = h.inspector.rows
        .filter(
          (o) =>
            match(o.name, o.category, o.type, o.id) &&
            (!this.expanded.size || this.expanded.has(o.category)),
        )
        .sort((a, b) =>
          this.sort === "cpu" || this.sort === "hierarchy"
            ? 0
            : Number(b[this.sort as keyof typeof b] ?? 0) -
              Number(a[this.sort as keyof typeof a] ?? 0),
        )
        .slice(0, 200);
      this.body.innerHTML = `<button data-action="refresh">Refresh scene cache</button><p>Cached at 1.5 s. Static triangle estimates include instances; attached texture/buffer attribution is shared and non-additive. No exact per-object GPU time is claimed. ${h.inspector.truncated ? "6000-object cap reached." : ""}</p>${table(
        [
          "Group / expand",
          "Objects / visible",
          "Meshes / instanced",
          "Instances",
          "Triangles est.",
          "Buffers est.",
          "Materials / tex / geo",
          "Group CPU avg ms",
        ],
        groups.map((g) => [
          `<button data-category="${encodeURIComponent(g.name)}">${this.expanded.has(g.name) ? "▾" : "▸"} ${esc(g.name)}</button>`,
          `${g.objects} / ${g.visible}`,
          `${g.meshes} / ${g.instanced}`,
          n(g.instances, 0),
          n(g.triangles, 0),
          mib(g.geometryBytes),
          `${g.materials} / ${g.textures} / ${g.geometries}`,
          n(groupCPU(g.name)),
        ]),
      )}<h3>Object cost analyzer · up to 200 results</h3>${table(
        [
          "Object / hierarchy",
          "Type",
          "Group",
          "Tris est.",
          "Buffers est.",
          "Textures est.",
          "Instances",
          "Materials",
          "Shadow / alpha",
          "Order / culling",
        ],
        objects.map((o) => [
          `<button data-object="${o.id}" title="ID ${o.id}, parent ${o.parent}">${"· ".repeat(Math.min(6, o.depth))}${esc(o.name)}</button>`,
          esc(o.type),
          esc(o.category),
          n(o.triangles, 0),
          mib(o.geometryBytes),
          mib(o.textureBytes),
          n(o.instances, 0),
          o.materials,
          `${o.shadow} / ${o.transparent}`,
          `${o.renderOrder} / ${o.culled}`,
        ]),
      )}<pre>${esc(JSON.stringify(h.inspector.details(), null, 2))}</pre><p>Per-object CPU update frequency/time: N/A unless explicitly instrumented. Group CPU columns show actual group zones and may include streaming; they are not per-mesh times. POIs: N/A, no standalone manager.</p>`;
    } else if (this.tab === "Chunks") {
      const workers = p.workers.all().filter((w) => match(w.family, w.key));
      const workerSummary = table(
        [
          "Worker family",
          "Completed samples",
          "Compute mean ms",
          "Compute p95 ms",
          "Compute max ms",
          "Task latency mean ms",
        ],
        ["terrain", "caves"].map((family) => {
          const rows = workers.filter((w) => w.family === family),
            compute = distribution(
              rows.flatMap((w) => (w.compute === null ? [] : [w.compute])),
            ),
            latency = distribution(
              rows.flatMap((w) => (w.latency === null ? [] : [w.latency])),
            );
          return [
            family,
            rows.length,
            compute.count ? n(compute.average) : "N/A",
            compute.count ? n(compute.p95) : "N/A",
            compute.count ? n(compute.max) : "N/A",
            latency.count ? n(latency.average) : "N/A",
          ];
        }),
      );
      this.body.innerHTML = `${workerSummary}<label>Chunk overlay <select name="chunk-debug"><option value="off">off</option>${["generation", "triangles", "lod", "memory", "status"].map((v) => `<option ${h.chunkView.mode === v ? "selected" : ""}>${v}</option>`).join("")}</select></label><p>Overlay adds one debug draw. Mesh construction/attachment is CPU time; exact isolated GPU upload time is N/A. Worker computation is elapsed worker execution, not OS CPU scheduling time. Latency includes queue/transfer and main-thread delivery.</p><div class="prof-stats">${stat("Loaded terrain", String(h.bindings.world.chunks.loadedCount))}${stat("Terrain pending + ready + running", String(h.bindings.world.chunks.queued))}${stat("Active cave regions", String(h.bindings.underground.regions.size))}${stat("Cave pending tasks", String(h.bindings.underground.streaming.queued))}</div><pre>${esc(JSON.stringify({ terrain: h.bindings.world.chunks.diagnostics, caves: h.bindings.underground.streaming.diagnostics, counters: Object.fromEntries([...p.counters].filter(([k]) => k.startsWith("terrain.") || k.startsWith("caves."))) }, null, 2))}</pre>${table(
        [
          "Worker",
          "Region",
          "Compute ms",
          "Total task latency ms",
          "Queue ms",
          "Discarded",
        ],
        workers
          .slice(-150)
          .reverse()
          .map((w) => [
            esc(w.family),
            esc(w.key),
            n(w.compute),
            n(w.latency),
            n(w.queue),
            String(w.stale),
          ]),
      )}`;
    } else if (this.tab === "Physics") {
      const world = h.bindings.physics.world;
      let active = 0,
        collisionMeshes = 0;
      world.forEachActiveRigidBody(() => active++);
      world.forEachCollider((c) => {
        if (c.shapeType() === RAPIER.ShapeType.TriMesh) collisionMeshes++;
      });
      this.body.innerHTML = `<div class="prof-stats">${stat("Rigid bodies", String(world.bodies.len()))}${stat("Active rigid bodies", String(active))}${stat("Colliders", String(world.colliders.len()))}${stat("Collision trimeshes", String(collisionMeshes))}${stat("Measured query calls", String(p.counters.get("physics.queries") ?? 0))}${stat("Character queries", String(p.counters.get("physics.characterQueries") ?? 0))}</div><label><input name="physics-debug" type="checkbox" ${h.bindings.physicsDebug.enabled ? "checked" : ""}> Rapier collider visualization</label><p>Query counts are cumulative during detailed capture; calls are synchronous, so no pending-query count is exposed. Rapier internal broadphase/narrowphase timings: N/A. Application query scopes are measured below.</p>${table(
        ["Zone", "Calls", "Average ms", "p95 ms", "Σ ms"],
        zones
          .filter((z) => /physics|player|collider/.test(z.name))
          .map((z) => [
            esc(z.name),
            n(z.calls, 0),
            n(z.average),
            n(z.p95),
            n(z.total),
          ]),
      )}`;
    } else if (this.tab === "AI") {
      const animals = [...h.bindings.animals.active.values()].filter((a) =>
          match(a.ai.definition.id, a.id, a.ai.state),
        ),
        species = ["deer", "boar", "wolf", "rabbit"];
      this.body.innerHTML = `<p>Search filters species, entity ID or state. Species tick times measure decision logic; movement/navigation lives in separate zones. Counts include only instrumented calls. Sleeping animals retain records and do not tick.</p>${table(
        [
          "Species",
          "Active",
          "Decision calls",
          "Mean decision ms",
          "Last decision ms",
          "Recent invocation Hz",
        ],
        species
          .filter((id) => match(id))
          .map((id) => {
            const z = systems.find((z) => z.name === `ai.species.${id}`);
            return [
              id,
              animals.filter((a) => a.ai.definition.id === id).length,
              z?.calls ?? 0,
              n(z?.average),
              n(z?.last),
              n(z?.frequency),
            ];
          }),
      )}<p>Sleeping records: ${h.bindings.store.wildlife.records.size - h.bindings.animals.active.size} · Default near AI interval ${h.bindings.animals.config.aiInterval}s / far ${h.bindings.animals.config.farAIInterval}s. Actual frequency follows invocation counts and recorded time.</p>${table(
        ["Entity", "Species", "State", "Stuck seconds", "Path waypoints"],
        animals
          .slice(0, 80)
          .map((a) => [
            esc(a.id),
            a.ai.definition.id,
            a.ai.state,
            n(a.ai.stuck),
            a.navigation.path.length,
          ]),
      )}${table(
        ["Measured zone", "Calls", "Mean ms", "p95 ms"],
        zones
          .filter(
            (z) => z.name.startsWith("ai.") || z.name === "wildlife.simulation",
          )
          .map((z) => [esc(z.name), n(z.calls, 0), n(z.average), n(z.p95)]),
      )}`;
    } else if (this.tab === "Effects") {
      const d = h.bindings.weather.renderer.precipitation.diagnostics;
      const stations = h.bindings.store.stations.metrics;
      this.body.innerHTML = `<div class="prof-stats">${stat("Active precipitation particles", String(d.particles))}${stat("Splashes", String(d.splashes))}${stat("Active dynamic lights", String(h.inspector.activeLights))}${stat("Scene lights / shadow lights", `${h.inspector.lights} / ${h.inspector.shadowLights}`)}${stat("Render resolution", `${r.width} × ${r.height}`)}</div><p>Particle draw calls are not exposed per object by common Info; scene complexity identifies particle batches. Actual total draw calls are on GPU tab. Inactive pooled lights may have zero intensity.</p>${table(
        ["Zone", "Last ms", "Average ms", "p95 ms"],
        zones
          .filter(
            (z) =>
              z.name.startsWith("weather.") ||
              z.name.includes("particles") ||
              z.name.includes("animation"),
          )
          .map((z) => [esc(z.name), n(z.last), n(z.average), n(z.p95)]),
      )}${table(
        ["Crafting station metric", "Value"],
        Object.entries(stations).map(([key, value]) => [esc(key), n(value)]),
      )}${isolates}`;
    } else if (this.tab === "Memory") {
      const trend = h.memory.all(),
        first = trend[0],
        latest = trend.at(-1),
        growth =
          first && latest ? latest.geometryBytes - first.geometryBytes : 0;
      this.body.innerHTML = `<div class="prof-stats">${stat("Browser JS heap", mib(last?.heap), "N/A when performance.memory is unsupported")}${stat("Three tracked geometries", String(r.geometries))}${stat("Three tracked textures", String(r.textures))}${stat("Attached geometry buffers", mib(h.inspector.geometryBytes), "Deduplicated ArrayBuffer byte estimate, includes instance buffers")}${stat("Attached texture estimate", mib(h.inspector.textureBytes), "Node graph / driver allocations may be absent; not total VRAM")}</div><button data-action="memory-mark">Mark route / unload checkpoint</button><p>Trend retains up to 1 hour at 1 Hz. Compare checkpoints after moving, returning and unloading. Growth alone is not proof of a leak. ${growth > 8e6 && latest && first && latest.chunks <= first.chunks ? "Potential retained-buffer growth with no chunk-count increase; inspect checkpoints and GC before assigning a cause." : ""}</p>${table(
        ["Time s", "JS heap", "Attached buffers est.", "Chunks", "Textures"],
        trend
          .slice(-120)
          .reverse()
          .map((m) => [
            n(m.time / 1000),
            mib(m.heap),
            mib(m.geometryBytes),
            m.chunks,
            m.textures,
          ]),
      )}`;
    } else
      this.body.innerHTML = `<button data-action="start">Start new recording (background CPU)</button><button data-action="stop">Stop background recording</button><button data-action="pause">${p.recording ? "Stop / pause" : "Resume"} recording</button><button data-action="clear">Clear history</button><button data-action="json">Download JSON report</button><button data-action="csv">Download CSV frames</button><p>Frame ring: ${p.frames.size}/16384; events ${p.events.size}/120; worker tasks ${p.workers.size}/512. No automatic upload. JSON includes build/world/backend/quality, nested zones, scene estimates, memory trend and A/B results. CSV includes frame measurements and inclusive zone columns. Missing metrics are blank or null.</p><pre>${esc(JSON.stringify(h.context(false), null, 2))}</pre>`;
    // Keep control identities/edited values stable while telemetry tables refresh.
    for (const fresh of this.body.querySelectorAll(
      "button,input,select,summary",
    )) {
      const old = controls.get(key(fresh));
      if (!old) continue;
      if (fresh instanceof HTMLButtonElement) {
        (old as HTMLButtonElement).disabled = fresh.disabled;
        old.textContent = fresh.textContent;
      }
      if (fresh instanceof HTMLInputElement && fresh.type === "checkbox")
        (old as HTMLInputElement).checked = fresh.checked;
      fresh.replaceWith(old);
    }
    for (const details of this.body.querySelectorAll("details"))
      details.open = opened.has(details.querySelector("summary")?.textContent);
    [
      ...this.body.querySelectorAll<HTMLElement>(".prof-table-wrap,pre"),
    ].forEach((element, index) => {
      if (scroll[index]) {
        element.scrollTop = scroll[index].top;
        element.scrollLeft = scroll[index].left;
      }
    });
  }
  private updateCPU(zones: ReturnType<PerformanceProfiler["zoneStats"]>): void {
    if (!this.cpuBody || !this.body.contains(this.cpuBody)) {
      this.cpuRows.clear();
      this.body.innerHTML = `<p>Measured wall durations on the main thread. Parent zones include children: do not sum them. Cumulative total is since Clear; percentiles use the last 256 invocations. Worker/IndexedDB async latency is separate.</p>${table(
        [
          "Zone",
          "Last ms",
          "Average ms",
          "p95 ms",
          "Max ms",
          "Calls",
          "Inclusive Σ ms",
          "Exclusive Σ ms",
        ],
        [],
      )}`;
      this.cpuBody = this.body.querySelector("tbody")!;
    }
    const wanted = new Set(zones.map((zone) => zone.name));
    for (const [name, row] of this.cpuRows) {
      if (wanted.has(name)) continue;
      row.remove();
      this.cpuRows.delete(name);
    }
    let cursor = this.cpuBody.firstElementChild;
    for (const zone of zones) {
      let row = this.cpuRows.get(zone.name);
      if (!row) {
        row = document.createElement("tr");
        for (let i = 0; i < 8; i++) row.insertCell();
        this.cpuRows.set(zone.name, row);
      }
      const values = [
        zone.name,
        n(zone.last),
        n(zone.average),
        n(zone.p95),
        n(zone.max),
        n(zone.calls, 0),
        n(zone.total),
        n(zone.exclusive),
      ];
      for (let i = 0; i < values.length; i++) {
        if (row.cells[i].textContent !== values[i])
          row.cells[i].textContent = values[i];
      }
      if (row !== cursor) this.cpuBody.insertBefore(row, cursor);
      cursor = row.nextElementSibling;
    }
  }
  private drawChart(frames: FrameSample[]): void {
    this.chartFrames = frames;
    const context = this.canvas.getContext("2d");
    if (!context) return;
    const w = this.canvas.width,
      h = this.canvas.height;
    context.clearRect(0, 0, w, h);
    context.fillStyle = "#0c141e";
    context.fillRect(0, 0, w, h);
    let peak = 40;
    for (const frame of frames) peak = Math.max(peak, frame.interval);
    const max = Math.min(150, peak),
      scale = (h - 24) / max;
    for (const threshold of [16.67, 33.33]) {
      context.strokeStyle = threshold < 20 ? "#8f813b" : "#91454d";
      context.beginPath();
      context.moveTo(0, h - threshold * scale);
      context.lineTo(w, h - threshold * scale);
      context.stroke();
      context.fillStyle = "#cbd6de";
      context.font = "13px monospace";
      context.fillText(`${threshold} ms`, 6, h - threshold * scale - 4);
    }
    // One bar per pixel at most; retain each column's worst frame so a short
    // spike cannot disappear behind a later, faster frame in the same column.
    const columns = Math.min(w, frames.length);
    const width = w / Math.max(1, columns);
    for (let i = 0; i < columns; i++) {
      const start = Math.floor((i * frames.length) / columns);
      const end = Math.floor(((i + 1) * frames.length) / columns);
      let interval = 0,
        selected = false;
      for (let j = start; j < end; j++) {
        interval = Math.max(interval, frames[j].interval);
        selected ||= frames[j].id === this.selectedFrame;
      }
      context.fillStyle = selected
        ? "#c8ecff"
        : interval > 33.33
          ? "#f1747c"
          : interval > 16.67
            ? "#e5c06b"
            : "#4ba9a2";
      context.fillRect(
        i * width,
        h - Math.min(max, interval) * scale,
        Math.max(1, width),
        Math.min(max, interval) * scale,
      );
    }
  }
  private drawMemoryChart(): void {
    this.chartFrames = [];
    const context = this.canvas.getContext("2d"),
      points = this.host.memory.all();
    if (!context) return;
    const w = this.canvas.width,
      h = this.canvas.height;
    context.fillStyle = "#0c141e";
    context.fillRect(0, 0, w, h);
    context.font = "13px monospace";
    context.fillStyle = "#c4dce5";
    context.fillText(
      "Memory trend · MiB · green: attached buffers estimate · blue: browser heap (when available)",
      12,
      18,
    );
    const max = Math.max(
      1,
      ...points.map((p) => (p.heap ?? p.geometryBytes) / 1048576),
    );
    for (const [key, color] of [
      ["geometryBytes", "#5fc8a8"],
      ["heap", "#76b3f2"],
    ] as const) {
      context.strokeStyle = color;
      context.beginPath();
      let started = false;
      for (let i = 0; i < points.length; i++) {
        const value = points[i][key];
        if (value === null) continue;
        const x = (i / Math.max(1, points.length - 1)) * w,
          y = h - 8 - (value / 1048576 / max) * (h - 35);
        if (!started) {
          context.moveTo(x, y);
          started = true;
        } else context.lineTo(x, y);
      }
      context.stroke();
    }
  }
  private rendererDetails(): string {
    const h = this.host,
      d = h.rendererDiagnostics.snapshot(),
      zones = h.core
        .zoneStats()
        .filter(
          (z) => z.name.startsWith("render.") && z.name !== "render.submit",
        );
    return `<h3>Renderer internals · synchronous CPU</h3><p>Nested timings overlap. Shader graph build is separate from pipeline creation and buffer uploads. Slow records retain object/material identity where available; these are not GPU execution times.</p><p>Preparing vegetation: ${h.bindings.preparation?.pending ?? 0} batches · Cached node builders: ${d.nodeBuilderStates ?? "N/A"} · pipelines: ${d.pipelines ?? "N/A"} · vertex / fragment programs: ${d.vertexPrograms ?? "N/A"} / ${d.fragmentPrograms ?? "N/A"}</p>${table(
      ["Operation", "Calls", "Mean ms", "Max ms", "Σ ms"],
      zones.map((z) => [
        esc(z.name),
        n(z.calls, 0),
        n(z.total / z.calls),
        ms(z.max),
        n(z.total),
      ]),
    )}${table(
      ["Frame", "Slow operation", "CPU ms", "Object", "Material", "Category"],
      h.rendererDiagnostics.slow
        .all()
        .slice(-24)
        .reverse()
        .map((x) => [
          x.frame,
          esc(x.operation),
          ms(x.duration),
          esc(x.object ?? "N/A"),
          esc(x.material ?? "N/A"),
          esc(x.category ?? "N/A"),
        ]),
    )}`;
  }
  dispose(): void {
    this.abort.abort();
    this.root.remove();
    this.hud.remove();
  }
}
