import {weatherSurface} from '../weather/WeatherUniforms';
import * as THREE from 'three/webgpu';
import {attribute,color,mix,positionWorld,sin,time} from 'three/tsl';
export function terrainMaterial():THREE.MeshStandardNodeMaterial {
  const material=new THREE.MeshStandardNodeMaterial({roughness:.96});
  const grain=sin(positionWorld.x.mul(12.71).add(sin(positionWorld.z.mul(8.39)))).mul(sin(positionWorld.z.mul(15.37).add(positionWorld.x.mul(.73))));
  weatherSurface(material,attribute('color','vec3').mul(grain.mul(.035).add(.975)),true);return material;
}
export function inlandWaterMaterial():THREE.MeshStandardNodeMaterial {
  const material=new THREE.MeshStandardNodeMaterial({roughness:.25,metalness:.12,side:THREE.DoubleSide});
  const ripple=sin(positionWorld.x.mul(.7).add(time.mul(.5))).mul(sin(positionWorld.z.mul(.55).sub(time.mul(.7)))).mul(.5).add(.5);
  material.colorNode=mix(color('#356f68'),color('#79a699'),ripple.mul(.24));return material;
}
export function inlandWaterGeometry(data:Float32Array|undefined):THREE.BufferGeometry|null {
  if(!data?.length)return null;const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(data,3));geometry.computeVertexNormals();geometry.computeBoundingSphere();return geometry;
}
