import {stationRegistry} from '../crafting/StationRegistry';
import {stationGeometry} from '../crafting/StationGeometry';
import {weatherSurface} from '../weather/WeatherUniforms';
import {attribute} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildingRegistry, triangleFootprint, squareFootprint, type BuildingType, type Vec3 } from './BuildingRegistry';
/** One merged, colored geometry per definition. Planks never become draw calls. */
export class BuildingGeometry {
  private cache = new Map<BuildingType, THREE.BufferGeometry>();
  readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .95, flatShading: true });
  constructor() {
    this.material.vertexColors=false;weatherSurface(this.material,attribute('color','vec3'));
    for (const d of buildingRegistry.all())
      this.cache.set(d.id, this.create(d.id));
  }
  get(type: BuildingType): THREE.BufferGeometry { return this.cache.get(type)!; }
  private create(id: BuildingType): THREE.BufferGeometry {
    const definition=buildingRegistry.get(id)!,type=definition.model??id;
    const parts: THREE.BufferGeometry[] = [], dummy = new THREE.Object3D(), color = new THREE.Color();
    let index = 0;
    const add = (geometry: THREE.BufferGeometry, position: Vec3 = [0, 0, 0], rotation: Vec3 = [0, 0, 0], paint = '#94724b') => {
      const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      geometry.dispose();
      g.deleteAttribute('uv');
      dummy.position.set(...position);
      dummy.rotation.set(...rotation);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      g.applyMatrix4(dummy.matrix);
      color.set(paint).multiplyScalar(.88 + (index++ % 7) * .035);
      const colors = new Float32Array(g.getAttribute('position').count * 3);
      for (let i = 0; i < colors.length; i += 3)
        color.toArray(colors, i);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      parts.push(g);
    };
    const box = (size: Vec3, position: Vec3, rotation: Vec3 = [0, 0, 0], paint = '#94724b') => add(new THREE.BoxGeometry(...size), position, rotation, paint);
    const beam = (a: Vec3, b: Vec3, width = .16) => {
      const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b), mid = start.clone().add(end).multiplyScalar(.5), direction = end.sub(start);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
      const e = new THREE.Euler().setFromQuaternion(q);
      box([width, direction.length(), width], mid.toArray() as Vec3, [e.x, e.y, e.z], '#5d4833');
    };
    const deck = (foundation: boolean) => {
      for (let i = 0; i < 12; i++)
        box([.238, .1, 2.98], [-1.375 + i * .25, -.05, 0]);
      for (const z of [-1.4, 1.4])
        box([3, .16, .18], [0, -.16, z], [0, 0, 0], '#5f4a34');
      for (const x of [-1.4, 1.4])
        box([.18, .16, 2.8], [x, -.16, 0], [0, 0, 0], '#6b5037');
      if (foundation) {
        for (const x of [-1.36, 1.36])
          for (const z of [-1.36, 1.36])
            box([.22, .78, .22], [x, -.49, z], [0, 0, 0], '#634c35');
        for (const z of [-1.38, 1.38])
          box([2.8, .18, .18], [0, -.62, z], [0, 0, 0], '#715238');
      }
    };
    const station=stationRegistry.get(id);if(station)stationGeometry(station.model,add);
    if(definition.opening){
      for(const part of definition.collisions){
        const [x,,z]=part.center,[w,,d]=part.half,n=Math.max(1,Math.ceil(w*2/.25)),step=w*2/n;
        for(let i=0;i<n;i++)box([step-.012,.10,d*2],[x-w+(i+.5)*step,-.05,z]);
        box([w*2,.14,Math.min(.14,d*2)],[x,-.17,z],[0,0,0],'#5d4833');
      }
    }
    if(type==='hatch'){
      const part=definition.collisions[0],w=part.half[0]*2,d=part.half[2]*2,[x,y,z]=part.center;
      for(let i=0;i<6;i++)box([w/6-.012,.1,d],[x-w/2+(i+.5)*w/6,y,z]);
      for(const px of [-w*.32,w*.32])box([.09,.025,d*.85],[x+px,y+.062,z],[0,0,0],'#48534c');
      for(const px of [-w*.32,w*.32])box([.13,.045,.16],[x+px,.01,-.08],[0,0,0],'#798079');
      box([.26,.04,.045],[x,.055,z-d*.30],[0,0,0],'#353e38');
    }
    if(type==='ladder'){
      const c=definition.climb!,height=c.height-.15,w=c.width;
      const at=(x:number,y:number,z:number):Vec3=>[x+c.offset[0],y+c.offset[1],z+c.offset[2]];
      for(const x of [-w/2-.05,w/2+.05])box([.09,height,.09],at(x,height/2,.55),[0,0,0],'#795538');
      for(let y=.22;y<height;y+=.27){box([w,.065,.10],at(0,y,.55),[0,0,0],'#b08a59');for(const x of [-w/2,w/2])box([.035,.04,.012],at(x,y,.61),[0,0,0],'#526057');}
    }
    if(type==='torch'){add(new THREE.CylinderGeometry(.035,.065,1.1,6),[0,.55,0]);add(new THREE.IcosahedronGeometry(.14,0),[0,1.15,0],[0,0,0],'#eb9f43');}
    if (!definition.opening&&(type === 'foundation' || type === 'floor'))
      deck(type === 'foundation');
    if (type === 'triangle-foundation') {
      const h = Math.sqrt(3) * 1.5;
      for (let i = 0; i < 12; i++) {
        const z0 = -h / 3 + i * h / 12 + .006, z1 = -h / 3 + (i + 1) * h / 12 - .006, w0 = 1.5 * (1 - (z0 + h / 3) / h), w1 = 1.5 * (1 - (z1 + h / 3) / h);
        const shape = new THREE.Shape();
        shape.moveTo(-w0, z0);
        shape.lineTo(w0, z0);
        shape.lineTo(w1, z1);
        shape.lineTo(-w1, z1);
        shape.closePath();
        const g = new THREE.ExtrudeGeometry(shape, { depth: .1, bevelEnabled: false });
        g.rotateX(Math.PI / 2);
        add(g);
      }
      for (let i = 0; i < 3; i++) {
        const a = triangleFootprint[i], b = triangleFootprint[(i + 1) % 3];
        beam([a[0], -.18, a[1]], [b[0], -.18, b[1]], .19);
        box([.22, .78, .22], [a[0] * .91, -.49, a[1] * .91], [0, 0, 0], '#634c35');
      }
    }
    if (type === 'wall') {
      for (let i = 0; i < 12; i++)
        box([.235, 2.98, .11], [-1.375 + i * .25, 1.5, 0]);
      for (const y of [.15, 1.45, 2.85])
        box([3, .14, .16], [0, y, .015], [0, 0, 0], '#604b35');
      for (const x of [-1.42, 1.42])
        box([.15, 3, .16], [x, 1.5, .01], [0, 0, 0], '#6a5036');
      beam([-1.3, .25, -.075], [1.3, 2.75, -.075], .10);
    }
    if (type === 'doorway') {
      for (const side of [-1, 1])
        for (let i = 0; i < 3; i++)
          box([.225, 2.95, .12], [side * (.92 + i * .225), 1.5, 0]);
      for (const x of [-.86, .86, -1.43, 1.43])
        box([.12, 3, .19], [x, 1.5, 0], [0, 0, 0], '#654d34');
      box([3, .38, .23], [0, 2.8, 0], [0, 0, 0], '#694f36');
    }
    if (type === 'door') {
      for (let i = 0; i < 7; i++)
        box([.214, 2.53, .10], [.115 + i * .222, 1.28, 0]);
      for (const y of [.25, 2.3])
        box([1.55, .13, .15], [.78, y, 0], [0, 0, 0], '#5e4934');
      beam([.13, .38, -.07], [1.42, 2.18, -.07], .10);
      for (const y of [.35, 2.2])
        box([.22, .09, .19], [.08, y, 0], [0, 0, 0], '#40473d');
      add(new THREE.TorusGeometry(.07, .015, 4, 10), [1.32, 1.28, .10], [0, 0, 0], '#444a3d');
    }
    if (type === 'roof') {
      for (let edge = 0; edge < 4; edge++) {
        const a = squareFootprint[edge], b = squareFootprint[(edge + 1) % 4];
        for (let i = 0; i < 12; i++) {
          const t0 = (i + .015) / 12, t1 = (i + .985) / 12, p0: Vec3 = [a[0] + (b[0] - a[0]) * t0, 0, a[1] + (b[1] - a[1]) * t0], p1: Vec3 = [a[0] + (b[0] - a[0]) * t1, 0, a[1] + (b[1] - a[1]) * t1], peak: Vec3 = [0, .85, 0];
          const g = new THREE.BufferGeometry(), points = [...p0, ...p1, ...peak, p0[0], -.08, p0[2], p1[0], -.08, p1[2], 0, .77, 0];
          g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
          g.setIndex([0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3, 5]);
          g.computeVertexNormals();
          add(g, [0, 0, 0], [0, 0, 0], '#80603f');
        }
        beam([a[0], -.04, a[1]], [b[0], -.04, b[1]], .14);
        beam([a[0], 0, a[1]], [0, .85, 0], .1);
      }
    }
    if (type === 'stairs') {
      for (let i = 0; i < 12; i++) {
        box([1.42, .18, .245], [0, (i + 1) * .25 - .09, 1.375 - i * .25]);
        box([1.46, .035, .045], [0, (i + 1) * .25 - .015, 1.49 - i * .25], [0, 0, 0], '#b29365');
      }
      for (const x of [-.62, .62])
        beam([x, -.15, 1.5], [x, 2.85, -1.5], .14);
    }
    if (type === 'pillar') {
      box([.22, 3, .22], [0, 1.5, 0], [0, 0, 0], '#7d5c3c');
      for (const y of [.15, 1.5, 2.85])
        box([.28, .13, .28], [0, y, 0], [0, 0, 0], '#5e4932');
    }
    if (type === 'storage-box') {
      for (let i = 0; i < 6; i++) {
        for (const z of [-.38, .38])
          box([.19, .72, .08], [-.5 + i * .2, .39, z]);
        box([.195, .10, .82], [-.5 + i * .2, .81, 0], [0, 0, 0], '#a28052');
      }
      for (const x of [-.58, .58])
        box([.08, .75, .8], [x, .39, 0]);
      for (const x of [-.4, .4]) {
        box([.055, .86, .86], [x, .43, 0], [0, 0, 0], '#495044');
      }
      box([.22, .14, .06], [0, .57, .45], [0, 0, 0], '#3e473b');
    }
    if (type === 'campfire') {
      for (let i = 0; i < 9; i++) {
        const a = i * Math.PI * 2 / 9;
        add(new THREE.IcosahedronGeometry(.17, 0), [Math.sin(a) * .43, .14, Math.cos(a) * .43], [i * .2, a, 0], '#777969');
      }
      for (let i = 0; i < 3; i++)
        add(new THREE.CylinderGeometry(.08, .1, .78, 6), [0, .13 + i * .03, 0], [0, i * Math.PI / 3, Math.PI / 2], '#624931');
      add(new THREE.IcosahedronGeometry(.22, 0), [0, .14, 0], [0, 0, 0], '#352d23');
    }
    if(type==='sleeping-bag'){
      box([.9,.14,1.95],[0,.07,0],[0,0,0],'#687856');box([.75,.12,.37],[0,.19,-.72],[0,0,0],'#bcaf8a');
      for(const z of [-.4,0,.4,.8])box([.92,.018,.025],[0,.15,z],[0,0,0],'#8d9a6a');
    }
    if(type==='loot-bag'){
      add(new THREE.IcosahedronGeometry(.38,1),[0,.27,0],[0,0,0],'#b79961');box([.08,.55,.5],[0,.27,0],[0,0,0],'#63533b');
    }
    const result = mergeGeometries(parts, false)!;
    parts.forEach(g => g.dispose());
    result.computeBoundingSphere();
    return result;
  }
  dispose(): void {
    for (const g of this.cache.values())
      g.dispose();
    this.cache.clear();
    this.material.dispose();
  }
}
