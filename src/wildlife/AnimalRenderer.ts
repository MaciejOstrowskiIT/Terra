import * as THREE from 'three/webgpu';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {animalRegistry,type Species} from './AnimalRegistry';
import type {AnimalAIController} from './AnimalAIController';
import type {Vec3} from '../building/BuildingRegistry';
export interface AnimalVisual {ai:AnimalAIController;position:Vec3;previous:Vec3;deathAge:number;phase:number;display:THREE.Vector3;displayYaw:number}
interface Model {body:THREE.BufferGeometry;head:THREE.BufferGeometry;leg:THREE.BufferGeometry;pivot:Vec3;legs:Vec3[]}
interface Batch {model:Model;body:THREE.InstancedMesh;head:THREE.InstancedMesh;legs:THREE.InstancedMesh}
function modelFor(species:Species):Model {
  const body:THREE.BufferGeometry[]=[],head:THREE.BufferGeometry[]=[];let target=body;
  const add=(geometry:THREE.BufferGeometry,position:Vec3,scale:Vec3,tint:string,angles:Vec3=[0,0,0])=>{
    if(geometry.index){const unindexed=geometry.toNonIndexed();geometry.dispose();geometry=unindexed;}
    const pose=new THREE.Matrix4().compose(new THREE.Vector3(...position),new THREE.Quaternion().setFromEuler(new THREE.Euler(...angles)),new THREE.Vector3(...scale));geometry.applyMatrix4(pose);
    const color=new THREE.Color(tint),values=new Float32Array(geometry.getAttribute('position').count*3);for(let i=0;i<values.length;i+=3){values[i]=color.r;values[i+1]=color.g;values[i+2]=color.b;}geometry.setAttribute('color',new THREE.BufferAttribute(values,3));target.push(geometry);
  };
  const ellipsoid=(p:Vec3,s:Vec3,color:string)=>add(new THREE.IcosahedronGeometry(1,1),p,s,color);
  const cone=(p:Vec3,s:Vec3,color:string,angles:Vec3=[0,0,0])=>add(new THREE.ConeGeometry(1,1,5),p,s,color,angles);
  const branch=(from:Vec3,to:Vec3,r:number,color:string)=>{
    const a=new THREE.Vector3(...from),b=new THREE.Vector3(...to),direction=b.clone().sub(a),g=new THREE.CylinderGeometry(r*.65,r,direction.length(),5);g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize()));add(g,a.add(b).multiplyScalar(.5).toArray() as Vec3,[1,1,1],color);
  };
  let pivot:Vec3,legHeight:number,legRadius:number,legs:Vec3[],fur:string;
  if(species==='deer'){
    fur='#98734c';ellipsoid([0,1.18,0],[.32,.44,.78],fur);ellipsoid([0,1.13,.5],[.24,.32,.3],'#d5bf90');ellipsoid([0,1.1,.86],[.12,.12,.2],'#e2d2aa');
    pivot=[0,1.72,-.7];target=head;ellipsoid([0,.16,-.09],[.18,.28,.3],fur);ellipsoid([0,.02,-.38],[.14,.12,.24],'#b39469');ellipsoid([0,.02,-.59],[.12,.085,.07],'#34362e');
    for(const side of [-1,1]){ellipsoid([side*.23,.34,.01],[.18,.08,.12],fur);branch([side*.1,.35,0],[side*.2,.93,.06],.028,'#d0ba8b');branch([side*.17,.65,.03],[side*.42,.84,.02],.023,'#d0ba8b');branch([side*.2,.85,.04],[side*.35,1.04,.14],.018,'#d0ba8b');ellipsoid([side*.16,.19,-.24],[.027,.03,.035],'#151d18');}
    legHeight=.86;legRadius=.065;legs=[[-.23,.82,-.48],[.23,.82,-.48],[-.23,.82,.5],[.23,.82,.5]];
  }else if(species==='boar'){
    fur='#655247';ellipsoid([0,.59,.03],[.46,.44,.75],fur);ellipsoid([0,.79,-.2],[.36,.25,.55],'#4c443d');for(let i=0;i<5;i++)cone([0,1.03,-.4+i*.16],[.07,.2,.1],'#3e3d33');
    pivot=[0,.58,-.58];target=head;ellipsoid([0,.04,-.12],[.32,.31,.4],fur);ellipsoid([0,-.03,-.45],[.24,.16,.19],'#a7826a');
    for(const side of [-1,1]){cone([side*.23,.34,.03],[.16,.25,.12],fur,[0,0,-side*.5]);ellipsoid([side*.23,.12,-.29],[.035,.04,.035],'#161c17');cone([side*.22,-.02,-.44],[.055,.3,.055],'#e4d5b2',[.25,0,-side*.6]);ellipsoid([side*.1,-.02,-.61],[.035,.025,.02],'#493e35');}
    legHeight=.35;legRadius=.09;legs=[[-.3,.35,-.4],[.3,.35,-.4],[-.3,.35,.43],[.3,.35,.43]];
  }else if(species==='wolf'){
    fur='#7f8580';ellipsoid([0,.85,0],[.29,.35,.71],fur);ellipsoid([0,1.02,-.42],[.35,.39,.34],'#969b8b');branch([0,.87,.52],[0,.63,1.14],.16,'#5e6863');
    pivot=[0,1,-.64];target=head;ellipsoid([0,.13,-.06],[.22,.28,.29],fur);ellipsoid([0,.01,-.37],[.14,.12,.29],'#b7b9a7');ellipsoid([0,.04,-.62],[.11,.08,.07],'#202a25');
    for(const side of [-1,1]){cone([side*.15,.43,.04],[.13,.34,.13],'#5f6b64');cone([side*.15,.43,-.02],[.075,.2,.07],'#b3a99a');ellipsoid([side*.18,.2,-.26],[.035,.03,.03],'#e3c36c');}
    legHeight=.64;legRadius=.06;legs=[[-.19,.62,-.43],[.19,.62,-.43],[-.19,.62,.43],[.19,.62,.43]];
  }else{
    fur='#aaa18c';ellipsoid([0,.29,.06],[.21,.26,.35],fur);ellipsoid([0,.24,.39],[.13,.13,.13],'#e0ddd0');
    pivot=[0,.4,-.22];target=head;ellipsoid([0,.05,-.06],[.17,.18,.2],fur);ellipsoid([0,-.025,-.25],[.07,.04,.045],'#c48b84');
    for(const side of [-1,1]){ellipsoid([side*.08,.34,.01],[.065,.3,.075],fur);ellipsoid([side*.08,.35,-.045],[.032,.22,.024],'#c2a596');ellipsoid([side*.14,.07,-.14],[.027,.03,.03],'#171e18');}
    legHeight=.16;legRadius=.055;legs=[[-.13,.16,-.19],[.13,.16,-.19],[-.16,.16,.17],[.16,.16,.17]];
  }
  if(species==='deer'){for(const part of head)part.translate(0,.42,-.2);pivot=[0,1.3,-.5];target=head;branch([0,0,0],[0,.53,-.28],.2,fur);}
  target=[];add(new THREE.CylinderGeometry(legRadius,legRadius*.8,legHeight,5),[0,-legHeight/2,0],[1,1,1],fur);ellipsoid([0,-legHeight+.035,-.035],[legRadius*1.3,.05,legRadius*1.7],species==='rabbit'?'#c8c1a8':'#3d4135');
  const merge=(parts:THREE.BufferGeometry[])=>{const g=mergeGeometries(parts)!;parts.forEach(p=>p.dispose());g.computeBoundingSphere();return g;};
  return {body:merge(body),head:merge(head),leg:merge(target),pivot,legs};
}
/** Three instanced batches per species; moving head and legs need no per-animal draw calls. */
export class AnimalRenderer {
  private group=new THREE.Group();private batches=new Map<Species,Batch>();private material=new THREE.MeshStandardNodeMaterial({vertexColors:true,roughness:1,flatShading:true});private dummy=new THREE.Object3D();private local=new THREE.Object3D();private matrix=new THREE.Matrix4();private tint=new THREE.Color();private farElapsed=1;
  constructor(scene:THREE.Scene){for(const d of animalRegistry.all()){const model=modelFor(d.id),body=new THREE.InstancedMesh(model.body,this.material,1024),head=new THREE.InstancedMesh(model.head,this.material,1024),legs=new THREE.InstancedMesh(model.leg,this.material,1024);for(const m of [body,head,legs]){m.count=0;m.frustumCulled=false;this.group.add(m);}this.batches.set(d.id,{model,body,head,legs});}scene.add(this.group);}
  update(dt:number,animals:Iterable<AnimalVisual>,camera:THREE.Vector3,animate=true):void {
    this.farElapsed+=dt;const farTick=this.farElapsed>=.15;if(farTick)this.farElapsed=0;const counts=new Map<Species,number>();
    for(const a of animals){
      const d=a.ai.definition,species=d.id,b=this.batches.get(species)!,index=counts.get(species)??0;counts.set(species,index+1);
      const near=Math.hypot(a.position[0]-camera.x,a.position[2]-camera.z)<65,blend=1-Math.exp(-dt*20);
      a.display.x+=(a.position[0]-a.display.x)*blend;a.display.y+=(a.position[1]-a.display.y)*blend;a.display.z+=(a.position[2]-a.display.z)*blend;a.displayYaw+=Math.atan2(Math.sin(a.ai.yaw-a.displayYaw),Math.cos(a.ai.yaw-a.displayYaw))*blend;
      if(animate&&(near||farTick))a.phase+=(near?dt:.15)*(a.ai.speed>3?13:6);const stride=a.ai.speed>0?.55:0;
      const dead=a.ai.record.dead,roll=dead?Math.min(1,a.deathAge/.65)*Math.PI/2:0;
      this.dummy.position.copy(a.display);const modelYaw=a.displayYaw+Math.PI;this.dummy.rotation.set(0,modelYaw,roll);this.dummy.scale.setScalar(1);if(!dead&&a.ai.speed===0)this.dummy.position.y+=Math.sin(a.phase)*.012;
      if(species==='rabbit'&&!dead&&a.ai.speed>0)this.dummy.position.y+=Math.max(0,Math.sin(a.phase))* .13;
      if(dead){this.dummy.position.x+=Math.cos(modelYaw)*Math.sin(roll)*d.height*.62;this.dummy.position.z-=Math.sin(modelYaw)*Math.sin(roll)*d.height*.62;this.dummy.position.y+=d.radius+.05;}this.dummy.updateMatrix();
      this.tint.set(a.ai.hurt>0?'#efaa91':'#ffffff');b.body.setMatrixAt(index,this.dummy.matrix);b.body.setColorAt(index,this.tint);
      const attacking=a.ai.state==='Attack',attackTime=a.ai.machine.elapsed,windup=Math.min(1,attackTime/d.windup);
      const attackPitch=species==='boar'?.5*windup:attackTime<d.windup?-.35*Math.sin(windup*Math.PI/2):.3*Math.max(0,1-(attackTime-d.windup)/.35);
      this.local.position.set(...b.model.pivot);this.local.rotation.set(dead?-.3:a.ai.state==='Graze'?-1.65:attacking?attackPitch:0,0,0);this.local.updateMatrix();this.matrix.multiplyMatrices(this.dummy.matrix,this.local.matrix);b.head.setMatrixAt(index,this.matrix);b.head.setColorAt(index,this.tint);
      for(let leg=0;leg<4;leg++){
        this.local.position.set(...b.model.legs[leg]);this.local.rotation.set(dead?.5:(Math.sin(a.phase+(leg===0||leg===3?0:Math.PI))*stride),0,0);this.local.updateMatrix();this.matrix.multiplyMatrices(this.dummy.matrix,this.local.matrix);b.legs.setMatrixAt(index*4+leg,this.matrix);b.legs.setColorAt(index*4+leg,this.tint);
      }
    }
    for(const [id,b] of this.batches){const count=counts.get(id)??0;for(const [mesh,n] of [[b.body,count],[b.head,count],[b.legs,count*4]] as const){mesh.count=n;mesh.visible=n>0;if(n){mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;}}}
  }
  clear():void {for(const b of this.batches.values())for(const m of [b.body,b.head,b.legs]){m.count=0;m.visible=false;}}
  dispose():void{this.group.removeFromParent();for(const b of this.batches.values()){b.model.body.dispose();b.model.head.dispose();b.model.leg.dispose();b.body.dispose();b.head.dispose();b.legs.dispose();}this.material.dispose();}
}
