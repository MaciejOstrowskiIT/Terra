import type { GrassExclusion } from "./GrassExclusion";
import * as THREE from "three/webgpu";
import {
  attribute,
  cameraPosition,
  color,
  mix,
  positionGeometry,
  modelWorldMatrix,
  sin,
  uniform,
  texture,
  float,
  vec3,
  vec4,
} from "three/tsl";
import {
  weatherUniforms,
  surfaceSnow,
  surfaceWet,
} from "../weather/WeatherUniforms";
export function grassMaterial(exclusion: GrassExclusion) {
  const distance = uniform(56),
    wind = uniform(1);
  const material = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    roughness: 0.95,
  });
  material.forceSinglePass = true;
  const reveal = uniform(0).onObjectUpdate(function ({ object }) {
    this.value = Number(object?.userData.grassReveal ?? 0);
  });
  // Deform raw geometry so Three applies instance translation exactly once,
  // after growth. Never scale a translated positionLocal varying.
  const root = attribute("grassRoot", "vec3");
  const basis = attribute("grassBasis", "vec2");
  const worldRoot = modelWorldMatrix.mul(vec4(root, 1)).xyz;
  const h = positionGeometry.y.max(0);
  const phase = worldRoot.x
    .mul(0.7)
    .add(worldRoot.z.mul(0.35))
    .add(weatherUniforms.clock.mul(1.8));
  const bend = sin(phase)
    .mul(h.mul(h))
    .mul(wind)
    .mul(weatherUniforms.windQuality)
    .mul(0.05);
  const fade = cameraPosition.xz
    .sub(worldRoot.xz)
    .length()
    .smoothstep(distance.mul(0.72), distance)
    .oneMinus();
  const center = modelWorldMatrix.mul(vec4(8, 0, 8, 1)).xyz;
  const detailFade = cameraPosition.xz
    .sub(center.xz)
    .length()
    .smoothstep(24, 32)
    .oneMinus();
  const detail = mix(float(1), detailFade, attribute("grassDetail", "float"));
  const uv = worldRoot.xz.sub(exclusion.origin).div(256);
  const inside = uv.x
    .greaterThanEqual(0)
    .and(uv.x.lessThanEqual(1))
    .and(uv.y.greaterThanEqual(0))
    .and(uv.y.lessThanEqual(1));
  const clear = inside.select(
    texture(exclusion.texture, uv).r.oneMinus(),
    float(1),
  );
  // Opaque root-anchored growth: no alpha overdraw, falling tiles or moving roots.
  const visibility = fade.mul(clear).mul(reveal).mul(detail);
  const windX = weatherUniforms.wind.x.mul(bend).clamp(-0.3, 0.3);
  const windZ = weatherUniforms.wind.y.mul(bend).clamp(-0.3, 0.3);
  const scaleSquared = basis.dot(basis).max(0.01);
  // Undo per-instance yaw/scale so automatic instancing restores world-space wind.
  const localWind = vec3(
    windX.mul(basis.x).sub(windZ.mul(basis.y)).div(scaleSquared),
    0,
    windX.mul(basis.y).add(windZ.mul(basis.x)).div(scaleSquared),
  );
  material.positionNode = positionGeometry.add(localWind).mul(visibility);
  const blade = attribute("color", "vec3").mul(
    mix(color("#355d1d"), color("#8aae48"), h.div(0.8).clamp(0, 1)),
  );
  material.colorNode = mix(
    blade.mul(surfaceWet.mul(0.2).oneMinus()),
    color("#e0e9de"),
    surfaceSnow,
  );
  material.emissiveNode = blade.mul(0.025).mul(weatherUniforms.daylight);
  return { material, distance, wind };
}
