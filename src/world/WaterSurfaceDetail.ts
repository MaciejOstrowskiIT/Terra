import * as THREE from "three/webgpu";
import {
  cameraPosition,
  cameraViewMatrix,
  float,
  mix,
  normalWorldGeometry,
  positionWorld,
  reflect,
  texture,
  time,
  uniform,
  renderGroup,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

/** The existing sky updates these uniforms; no reflection camera or render pass. */
export const waterSky = {
  horizon: uniform(new THREE.Color("#dbe6dd")).setGroup(renderGroup),
  zenith: uniform(new THREE.Color("#78aebf")).setGroup(renderGroup),
};

/** Small periodic, deterministic tangent-space normal map, generated once per lifetime. */
export function createWaterNormalTexture(): THREE.DataTexture {
  const size = 128,
    data = new Uint8Array(size * size * 4),
    waves = [
      [3, 1, 0.63, 0.25],
      [1, 4, 2.17, 0.2],
      [-5, 3, 4.31, 0.15],
      [7, 2, 1.49, 0.1],
      [-2, 9, 5.73, 0.07],
      [11, -7, 3.82, 0.045],
      [5, 13, 0.27, 0.025],
    ];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2,
        v = (y / size) * Math.PI * 2;
      let nx = 0,
        ny = 0;
      for (const [kx, ky, phase, amplitude] of waves) {
        const slope =
          (Math.cos(u * kx + v * ky + phase) * amplitude) / Math.hypot(kx, ky);
        nx += slope * kx;
        ny += slope * ky;
      }
      const inv = 1 / Math.hypot(nx, ny, 1),
        i = (y * size + x) * 4;
      data[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  map.name = "Shared periodic water normals";
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

let shared: { map: THREE.DataTexture; users: number } | null = null;
function retainNormals(material: THREE.Material): THREE.DataTexture {
  const resource = (shared ??= { map: createWaterNormalTexture(), users: 0 });
  resource.users++;
  const release = () => {
    material.removeEventListener("dispose", release);
    if (--resource.users === 0) {
      resource.map.dispose();
      if (shared === resource) shared = null;
    }
  };
  material.addEventListener("dispose", release);
  return resource.map;
}

/** Two mip-filtered samples; world-aligned waves never displace the shoreline. */
export function waterSurfaceDetail(
  material: THREE.MeshStandardNodeMaterial,
  strength: THREE.Node = float(0.25),
) {
  const map = retainNormals(material),
    // Unequal rotations/scales avoid aligned repeats and cross-hatched glints.
    uvA = vec2(
      positionWorld.x.mul(0.81).add(positionWorld.z.mul(0.59)),
      positionWorld.z.mul(0.81).sub(positionWorld.x.mul(0.59)),
    )
      .mul(0.035)
      .add(vec2(time.mul(0.009), time.mul(-0.006))),
    uvB = vec2(
      positionWorld.x.mul(0.45).sub(positionWorld.z.mul(0.89)),
      positionWorld.z.mul(0.45).add(positionWorld.x.mul(0.89)),
    )
      .mul(0.061)
      .add(vec2(time.mul(-0.005), time.mul(0.008))),
    slope = texture(map, uvA).rg.add(texture(map, uvB).rg).sub(1).mul(strength),
    normal = normalWorldGeometry.add(vec3(slope.x, 0, slope.y)).normalize(),
    view = cameraPosition.sub(positionWorld).normalize(),
    fresnel = view
      .dot(normal)
      .abs()
      .clamp(0, 1)
      .oneMinus()
      .pow(5)
      .mul(0.98)
      .add(0.02),
    reflection = reflect(view.negate(), normal),
    sky = mix(
      waterSky.horizon,
      waterSky.zenith,
      reflection.y.smoothstep(-0.04, 0.65),
    );
  material.normalNode = cameraViewMatrix.mul(vec4(normal, 0)).xyz.normalize();
  material.emissiveNode = sky.mul(fresnel).mul(0.45);
  return { fresnel };
}
