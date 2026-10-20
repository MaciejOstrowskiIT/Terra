import * as THREE from "three/webgpu";
import {
  uniform,
  texture,
  positionWorld,
  normalWorld,
  positionLocal,
  sin,
  vec3,
  color,
  mix,
  float,
} from "three/tsl";
const fieldData = new Uint8Array(5 * 5 * 4),
  coverData = new Float32Array(64 * 64 * 4).fill(-10000);
export const waterRain = uniform(0);
export const fieldTexture = new THREE.DataTexture(
  fieldData,
  5,
  5,
  THREE.RGBAFormat,
);
fieldTexture.minFilter = fieldTexture.magFilter = THREE.LinearFilter;
fieldTexture.needsUpdate = true;
export const coverTexture = new THREE.DataTexture(
  coverData,
  64,
  64,
  THREE.RGBAFormat,
  THREE.FloatType,
);
coverTexture.minFilter = coverTexture.magFilter = THREE.NearestFilter;
coverTexture.needsUpdate = true;
export const weatherUniforms = {
  rain: waterRain,
  clock: uniform(0),
  wind: uniform(new THREE.Vector2()),
  fieldOrigin: uniform(new THREE.Vector2()),
  coverOrigin: uniform(new THREE.Vector2()),
  surfaces: uniform(0),
  puddles: uniform(0),
  seaLevel: uniform(0),
  windQuality: uniform(0),
  daylight: uniform(1),
};
const uv = positionWorld.xz
    .sub(weatherUniforms.fieldOrigin)
    .div(2048)
    .mul(4 / 5)
    .add(0.1),
  field = texture(fieldTexture, uv);
const coverUV = positionWorld.xz.sub(weatherUniforms.coverOrigin).div(128),
  inside = coverUV.x
    .greaterThanEqual(0)
    .and(coverUV.x.lessThanEqual(1))
    .and(coverUV.y.greaterThanEqual(0))
    .and(coverUV.y.lessThanEqual(1));
const roof = texture(coverTexture, coverUV).r,
  exposure = inside.select(
    positionWorld.y
      .greaterThanEqual(roof.sub(0.1))
      .select(float(1), float(0.04)),
    float(1),
  );
export const surfaceWet = field.r.mul(weatherUniforms.surfaces).mul(exposure),
  surfaceSnow = field.g
    .mul(weatherUniforms.surfaces)
    .mul(exposure)
    .mul(normalWorld.y.smoothstep(0.25, 0.85));
export function weatherSurface(
  material: THREE.MeshStandardNodeMaterial,
  base: ReturnType<typeof color> | any,
  ground = false,
): void {
  const patch = sin(
    positionWorld.x.mul(0.17).add(sin(positionWorld.z.mul(0.14))),
  )
    .mul(sin(positionWorld.z.mul(0.21)))
    .smoothstep(0.4, 0.75);
  const lowland = float(1).sub(
    positionWorld.y.sub(weatherUniforms.seaLevel).smoothstep(5, 120),
  );
  const puddle = ground
    ? patch
        .mul(normalWorld.y.smoothstep(0.94, 0.995))
        .mul(surfaceWet.smoothstep(0.55, 0.9))
        .mul(lowland)
        .mul(weatherUniforms.puddles)
    : float(0);
  const shelter = ground
      ? exposure
      : inside.select(
          positionWorld.y
            .greaterThanEqual(roof.sub(1.1))
            .select(float(1), float(0.04)),
          float(1),
        ),
    wet = field.r.mul(weatherUniforms.surfaces).mul(shelter),
    snow = field.g
      .mul(weatherUniforms.surfaces)
      .mul(shelter)
      .mul(normalWorld.y.smoothstep(0.25, 0.85));
  material.colorNode = mix(
    base.mul(float(1).sub(wet.mul(0.25))),
    color("#dbe5df"),
    snow.mul(0.9),
  );
  material.roughnessNode = mix(float(0.95), float(0.36), wet)
    .sub(puddle.mul(0.23))
    .max(0.13);
}
export function vegetationWeather(
  material: THREE.MeshStandardNodeMaterial,
): void {
  const h = positionLocal.y.max(0),
    phase = positionWorld.x
      .mul(0.13)
      .add(positionWorld.z.mul(0.09))
      .add(weatherUniforms.clock.mul(1.7)),
    bend = h
      .mul(h)
      .mul(0.0008)
      .add(h.min(1).mul(0.015))
      .mul(sin(phase))
      .mul(weatherUniforms.windQuality);
  material.positionNode = positionLocal.add(
    vec3(
      weatherUniforms.wind.x.mul(bend).clamp(-0.6, 0.6),
      0,
      weatherUniforms.wind.y.mul(bend).clamp(-0.6, 0.6),
    ),
  );
  material.colorNode = color(material.color).mul(
    float(1).sub(surfaceWet.mul(0.18)),
  );
  material.emissiveNode = color("#d8e3df")
    .mul(surfaceSnow.mul(0.45))
    .mul(weatherUniforms.daylight);
  material.roughnessNode = mix(float(1), float(0.58), surfaceWet);
}
