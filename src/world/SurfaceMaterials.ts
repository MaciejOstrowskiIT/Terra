import { weatherSurface, weatherUniforms } from "../weather/WeatherUniforms";
import * as THREE from "three/webgpu";
import {
  attribute,
  color,
  fwidth,
  mix,
  positionWorld,
  sin,
  time,
} from "three/tsl";
import { waterPreset } from "../water/WaterDefinitions";
import { profiler } from "../profiling/PerformanceProfiler";
import { waterSurfaceDetail } from "./WaterSurfaceDetail";
export function terrainMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.96 });
  const grain = sin(
    positionWorld.x.mul(12.71).add(sin(positionWorld.z.mul(8.39))),
  ).mul(sin(positionWorld.z.mul(15.37).add(positionWorld.x.mul(0.73))));
  weatherSurface(
    material,
    attribute("color", "vec3").mul(grain.mul(0.035).add(0.975)),
    true,
  );
  return material;
}
export function inlandWaterMaterial(): THREE.MeshStandardNodeMaterial {
  const p = waterPreset();
  const material = new THREE.MeshStandardNodeMaterial({
    roughness: p.roughness,
    metalness: 0.08,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: p.opacity,
    depthWrite: false,
    // Bias only raster depth: keep the physical water level and shoreline intact.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  material.forceSinglePass = true;
  const flow = attribute("waterFlowDepth", "vec3"),
    // Never multiply time by a spatially varying current. Its phase gradient
    // grows without bound, eventually producing crawling/aliased triangle edges.
    phase = positionWorld.x
      .mul(0.45)
      .add(positionWorld.z.mul(0.29))
      .sub(time.mul(0.55))
      .add(flow.x.mul(0.12))
      .add(flow.y.mul(0.08)),
    crossPhase = positionWorld.x
      .mul(-0.23)
      .add(positionWorld.z.mul(0.51))
      .sub(time.mul(0.37)),
    resolved = fwidth(phase)
      .max(fwidth(crossPhase))
      .smoothstep(0.6, 2.2)
      .oneMinus(),
    shoreline = flow.z.smoothstep(0.025, 0.32),
    ripple = sin(phase)
      .mul(sin(crossPhase))
      .mul(resolved)
      .mul(shoreline)
      .mul(0.5)
      .add(0.5),
    depth = flow.z.div(5).clamp(0, 1),
    foam = flow.z.smoothstep(0.03, 0.4).oneMinus().mul(shoreline).mul(0.18);
  const baseWater = mix(
    mix(color(p.shallow), color(p.deep), depth).mul(ripple.mul(0.06).add(0.96)),
    color(p.foam),
    foam,
  );
  const rainPhase = positionWorld.x
      .mul(3.1)
      .add(positionWorld.z.mul(2.7))
      .add(time.mul(2)),
    rainRipple = sin(rainPhase)
      .mul(fwidth(rainPhase).smoothstep(0.6, 2.2).oneMinus())
      .mul(shoreline)
      .mul(weatherUniforms.rain)
      .mul(0.035)
      .add(1);
  const { fresnel } = waterSurfaceDetail(material, shoreline.mul(0.22));
  material.colorNode = baseWater.mul(rainRipple).mul(fresnel.mul(-0.45).add(1));
  material.opacityNode = shoreline.mul(p.opacity);
  material.roughnessNode = ripple
    .mul(0.08)
    .add(p.roughness)
    .add(weatherUniforms.rain.mul(0.08));
  return material;
}
export function inlandWaterGeometry(
  data: Float32Array | undefined,
  flow?: Float32Array,
): THREE.BufferGeometry | null {
  if (!data?.length) return null;
  const started = performance.now();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(data, 3));
  const values = flow ?? new Float32Array(data.length);
  if (!flow) for (let i = 2; i < values.length; i += 3) values[i] = 2;
  geometry.setAttribute("waterFlowDepth", new THREE.BufferAttribute(values, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  profiler.setCounter("water.streamingMs", performance.now() - started);
  return geometry;
}
