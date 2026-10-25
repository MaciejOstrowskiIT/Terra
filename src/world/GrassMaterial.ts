import type { GrassExclusion } from "./GrassExclusion";
import * as THREE from "three/webgpu";
import {
  attribute,
  cameraPosition,
  color,
  mix,
  positionLocal,
  positionWorld,
  sin,
  uniform,
  texture,
  float,
  vec3,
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
  const h = positionLocal.y.max(0);
  const phase = positionWorld.x
    .mul(0.7)
    .add(positionWorld.z.mul(0.35))
    .add(weatherUniforms.clock.mul(1.8));
  const bend = sin(phase)
    .mul(h.mul(h))
    .mul(wind)
    .mul(weatherUniforms.windQuality)
    .mul(0.05);
  const fade = cameraPosition.xz
    .sub(positionWorld.xz)
    .length()
    .smoothstep(distance.mul(0.72), distance)
    .oneMinus();
  const uv = positionWorld.xz.sub(exclusion.origin).div(256);
  const inside = uv.x
    .greaterThanEqual(0)
    .and(uv.x.lessThanEqual(1))
    .and(uv.y.greaterThanEqual(0))
    .and(uv.y.lessThanEqual(1));
  const clear = inside.select(
    texture(exclusion.texture, uv).r.oneMinus(),
    float(1),
  );
  // Collapse at the distance boundary without alpha overdraw or sorting.
  material.positionNode = vec3(
    positionLocal.x.add(weatherUniforms.wind.x.mul(bend).clamp(-0.3, 0.3)),
    positionLocal.y,
    positionLocal.z.add(weatherUniforms.wind.y.mul(bend).clamp(-0.3, 0.3)),
  ).mul(fade.mul(clear));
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
