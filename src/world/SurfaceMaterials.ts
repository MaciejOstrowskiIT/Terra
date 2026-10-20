import {weatherSurface,weatherUniforms} from '../weather/WeatherUniforms';
import * as THREE from 'three/webgpu';
import {attribute,color,mix,positionWorld,sin,time} from 'three/tsl';
import {waterPreset} from '../water/WaterDefinitions';
import {profiler} from '../profiling/PerformanceProfiler';
export function terrainMaterial():THREE.MeshStandardNodeMaterial {
  const material=new THREE.MeshStandardNodeMaterial({roughness:.96});
  const grain=sin(positionWorld.x.mul(12.71).add(sin(positionWorld.z.mul(8.39)))).mul(sin(positionWorld.z.mul(15.37).add(positionWorld.x.mul(.73))));
  weatherSurface(material,attribute('color','vec3').mul(grain.mul(.035).add(.975)),true);return material;
}
export function inlandWaterMaterial():THREE.MeshStandardNodeMaterial {
  const p=waterPreset();
  const material=new THREE.MeshStandardNodeMaterial({roughness:p.roughness,metalness:.08,side:THREE.DoubleSide,transparent:true,opacity:p.opacity,depthWrite:false});
  material.forceSinglePass=true;
  const flow=attribute('waterFlowDepth','vec3'),phase=positionWorld.x.mul(.9).add(positionWorld.z.mul(.63)).sub(time.mul(flow.x.mul(.9).add(flow.y.mul(.63)).add(.2)));
  const ripple=sin(phase).mul(sin(phase.mul(1.7))).mul(.5).add(.5),depth=flow.z.div(5).clamp(0,1),foam=flow.z.smoothstep(.03,.4).oneMinus().mul(ripple.mul(.4).add(.15));
  const baseWater=mix(mix(color(p.shallow),color(p.deep),depth).mul(ripple.mul(.12).add(.92)),color(p.foam),foam);
  const rainRipple=sin(positionWorld.x.mul(17).add(positionWorld.z.mul(13)).add(time.mul(5))).mul(weatherUniforms.rain).mul(.035).add(1);
  material.colorNode=baseWater.mul(rainRipple);material.roughnessNode=ripple.mul(.08).add(p.roughness).add(weatherUniforms.rain.mul(.08));return material;
}
export function inlandWaterGeometry(data:Float32Array|undefined,flow?:Float32Array):THREE.BufferGeometry|null {
  if(!data?.length)return null;const started=performance.now();const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(data,3));const values=flow??new Float32Array(data.length);if(!flow)for(let i=2;i<values.length;i+=3)values[i]=2;geometry.setAttribute('waterFlowDepth',new THREE.BufferAttribute(values,3));geometry.computeVertexNormals();geometry.computeBoundingSphere();profiler.setCounter("water.streamingMs",performance.now()-started);return geometry;
}
