import * as THREE from 'three/webgpu';
import type { EquipmentService } from './EquipmentService';
import type {CombatAnimation} from '../combat/CombatTypes';
/** Camera-relative visual props only; never included in physics or target lists. */
export class HeldItemRenderer {
  readonly fishingTip=new THREE.Vector3();fishingReel=false;fishingCharge=0;private rodTip?:THREE.Object3D;private reel?:THREE.Mesh;
  readonly root = new THREE.Group();
  private models = new Map<string, THREE.Group>();
  private geometry: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private torchFlame?:THREE.Mesh;
  private selected = '';
  private switchedAt = 0;
  private swingAt = -10;
  private elapsed = 0;
  private bowStrings:THREE.Mesh[]=[];
  private blockBlend=0;
  private targetPosition=new THREE.Vector3();private targetRotation=new THREE.Vector3();
  private bowArrow?:THREE.Group;
  constructor(private equipment: EquipmentService, camera: THREE.PerspectiveCamera, scene: THREE.Scene) {
    const wood = new THREE.MeshStandardNodeMaterial({ color: '#87603c', roughness: 1, depthTest: false, depthWrite: false });
    const stone = new THREE.MeshStandardNodeMaterial({ color: '#9ba69b', roughness: 1, flatShading: true, depthTest: false, depthWrite: false });
    const wrap = new THREE.MeshStandardNodeMaterial({ color: '#c4ae75', roughness: 1, depthTest: false, depthWrite: false });
    this.materials.push(wood, stone, wrap);
    const rodMaterials=new Map<THREE.Material,THREE.Material>();
    const part = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Group, x = 0, y = 0, z = 0) => {
      if(parent.name==='rod'){let held=rodMaterials.get(m);if(!held){held=m.clone();(held as THREE.MeshStandardNodeMaterial).color.copy((m as THREE.MeshStandardNodeMaterial).color);held.transparent=true;held.opacity=1;this.materials.push(held);rodMaterials.set(m,held);}m=held;}
      this.geometry.push(g);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.renderOrder = 10000;
      mesh.frustumCulled = false;
      parent.add(mesh);
      return mesh;
    };
    for (const model of ['axe', 'pickaxe', 'club', 'spear', 'sword', 'bow','torch','rod']) {
      const group = new THREE.Group();
      group.name=model;
      if(model!=='bow')part(new THREE.CylinderGeometry(.025, .034, model==='spear'?1.45:.66, 6), wood, group, 0, 0);
      for (let i = 0; i < 4; i++)
        part(new THREE.CylinderGeometry(.036, .036, .015, 6), wrap, group, 0, .19 + i * .022);
      if(model==='torch'){const flame=new THREE.MeshBasicNodeMaterial({color:'#ffbc55',depthTest:false,depthWrite:false});this.materials.push(flame);this.torchFlame=part(new THREE.IcosahedronGeometry(.1,0).scale(.8,1.8,.8),flame,group,0,.43);}
      if(model==='rod'){part(new THREE.CylinderGeometry(.008,.025,1.65,6),wood,group,0,.45);this.reel=part(new THREE.TorusGeometry(.06,.015,4,10),stone,group,.05,-.1);part(new THREE.CylinderGeometry(.002,.002,1.2,4),wrap,group,.04,.5);} if (model === 'axe') {
        const head = part(new THREE.CylinderGeometry(.12, .09, .065, 5), stone, group, .065, .26);
        head.rotation.z = Math.PI / 2;
        head.scale.set(1, .9, 1.3);
        part(new THREE.BoxGeometry(.15, .15, .065), stone, group, .12, .25);
      }
      if (model === 'pickaxe') {
        const a = part(new THREE.ConeGeometry(.055, .25, 5), stone, group, -.11, .27);
        a.rotation.z = Math.PI / 2;
        const b = part(new THREE.ConeGeometry(.055, .25, 5), stone, group, .11, .27);
        b.rotation.z = -Math.PI / 2;
      }
      if (model === 'club') {
        part(new THREE.CylinderGeometry(.08, .045, .35, 6), wood, group, 0, .23);
        part(new THREE.IcosahedronGeometry(.08, 0), wood, group, 0, .42);
      }
      if(model==='spear'){
        part(new THREE.ConeGeometry(.065,.26,4),stone,group,0,.85);
        group.rotation.x=-.55;
      }
      if(model==='sword'){
        part(new THREE.BoxGeometry(.08,.65,.025),stone,group,0,.38);
        part(new THREE.ConeGeometry(.055,.12,4),stone,group,0,.765);
        part(new THREE.BoxGeometry(.28,.045,.07),wrap,group,0,.08);
      }
      if(model==='torch'&&this.torchFlame)this.torchFlame.scale.y=1+Math.sin(this.elapsed*11)*.12;
    if(model==='bow'){
        const curve=new THREE.QuadraticBezierCurve3(new THREE.Vector3(0,-.5,0),new THREE.Vector3(-.3,0,-.15),new THREE.Vector3(0,.5,0));
        part(new THREE.TubeGeometry(curve,12,.022,5,false),wood,group);
        for(const sign of [-1,1]){const string=part(new THREE.CylinderGeometry(.003,.003,.5,4),wrap,group,0,sign*.25);this.bowStrings.push(string);}
        this.bowArrow=new THREE.Group();group.add(this.bowArrow);
        const shaft=part(new THREE.CylinderGeometry(.006,.006,.65,4),wood,this.bowArrow,0,0,-.18);shaft.rotation.x=Math.PI/2;
        const tip=part(new THREE.ConeGeometry(.025,.08,4),stone,this.bowArrow,0,0,-.54);tip.rotation.x=-Math.PI/2;
      }
      group.rotation.set(.12, 0, -.28);
      if(model==='rod')group.rotation.set(-.85,0,-.14);
      if(model==='rod'){this.rodTip=new THREE.Object3D();this.rodTip.position.set(0,1.275,0);group.add(this.rodTip);}
      group.visible = false;
      this.models.set(model, group);
      this.root.add(group);
    }
    this.root.position.set(.39, -.34, -.65);
    this.root.scale.setScalar(.8);
    camera.add(this.root);
    scene.add(camera);
  }
  swing(): void {
    this.swingAt = this.elapsed;
  }
  update(dt: number, speed: number, visible: boolean, animation?:CombatAnimation): void {
    this.elapsed += dt;
    const model = this.equipment.definition.equipment?.model ?? '';
    if (model !== this.selected) {
      this.selected = model;
      this.switchedAt = this.elapsed;
      for (const [id, group] of this.models)
        group.visible = id === model;
    }
    this.root.visible = visible && Boolean(model);
    const activeModel=this.models.get(model);if(activeModel)activeModel.visible=true;
    if (!this.root.visible)
      return;
    const t = this.elapsed - this.swingAt, appear = Math.min(1, (this.elapsed - this.switchedAt) / .18);
    let swing=t>=0&&t<.4?Math.sin(t/.4*Math.PI):0,windup=0;
    if(animation){const p=animation.progress;windup=animation.phase==='windup'?Math.sin(p*Math.PI/2):animation.phase==='active'?Math.cos(p*Math.PI/2):0;swing=animation.phase==='active'?Math.sin(p*Math.PI/2):animation.phase==='recovery'?Math.cos(p*Math.PI/2):0;}
    const sway = Math.min(1, speed / 5);
    this.root.position.set(.39 + Math.sin(this.elapsed * 7) * .012 * sway - swing * .13, -.34 + Math.abs(Math.cos(this.elapsed * 7)) * .012 * sway - (1 - appear) * .35 - swing * .06, -.65 - swing * .08);
    this.root.rotation.set(-swing * .8, .1 + swing * .25, -swing * .7 + Math.sin(this.elapsed * 3) * .008);
    this.root.rotation.x+=windup*.45;
    if(animation?.style==='thrust'){this.root.position.z-=swing*.38;this.root.rotation.set(-.6+windup*.2,.1,-.2);}
    this.blockBlend+=(Number(Boolean(animation?.blocking))-this.blockBlend)*(1-Math.exp(-dt*18));
    this.root.position.lerp(this.targetPosition.set(.12,-.22,-.48),this.blockBlend);
    this.targetRotation.set(-.15,.1,1.05);this.root.rotation.x+=(this.targetRotation.x-this.root.rotation.x)*this.blockBlend;this.root.rotation.y+=(this.targetRotation.y-this.root.rotation.y)*this.blockBlend;this.root.rotation.z+=(this.targetRotation.z-this.root.rotation.z)*this.blockBlend;
    if(model==='torch'&&this.torchFlame)this.torchFlame.scale.y=1+Math.sin(this.elapsed*11)*.12;
    if(model==='bow'){
      const draw=animation?.phase==='drawing'?animation.draw:animation?.phase==='release'?(1-animation.progress)*.08:0;
      this.root.position.set(.2-draw*.08,-.23,-.6+draw*.08);this.root.rotation.set(0,.25,0);
      for(let i=0;i<this.bowStrings.length;i++){const string=this.bowStrings[i],sign=i===0?-1:1;string.position.z=draw*.11;string.scale.y=Math.hypot(.5,draw*.22)/.5;string.rotation.x=-sign*Math.atan2(draw*.22,.5);}
      if(this.bowArrow){this.bowArrow.visible=animation?.phase==='drawing';this.bowArrow.position.z=draw*.22;}
    }
    if(animation?.hit){this.root.position.y-=animation.hit*.12;this.root.rotation.z+=animation.hit*.4;}
    this.root.scale.setScalar(.8);
    if(model==='rod'){this.root.rotation.x+=this.fishingCharge*.2+Math.sin(this.elapsed*12)*(this.fishingReel?.025:0);this.rodTip?.getWorldPosition(this.fishingTip);if(this.reel&&this.fishingReel)this.reel.rotation.z+=dt*12;}
  }
  async warm(renderer: THREE.WebGPURenderer, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    for (const g of this.models.values())
      g.visible = true;
    try {
      await renderer.compileAsync(this.root, camera, scene);
    }
    finally {
      this.selected='';
      for (const g of this.models.values())
        g.visible = false;
    }
  }
  dispose(): void {
    this.root.removeFromParent();
    for (const g of this.geometry)
      g.dispose();
    for (const m of this.materials)
      m.dispose();
    this.models.clear();
  }
}

