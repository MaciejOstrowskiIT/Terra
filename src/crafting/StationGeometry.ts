import * as THREE from 'three/webgpu';
import type {Vec3} from '../building/BuildingRegistry';
import type {StationModel} from './StationRegistry';
type Add=(geometry:THREE.BufferGeometry,position?:Vec3,rotation?:Vec3,color?:string)=>void;
export function stationGeometry(model:StationModel,add:Add):void{
  const box=(s:Vec3,p:Vec3,c='#785735',r:Vec3=[0,0,0])=>add(new THREE.BoxGeometry(...s),p,r,c);
  const anvil=(x=0,z=0)=>{box([.38,.7,.4],[x,.35,z],'#3a4145');box([.75,.2,.48],[x,.78,z],'#6e797d');add(new THREE.ConeGeometry(.23,.55,4),[x+.55,.78,z],[0,0,-Math.PI/2],'#768187');box([.9,.12,.65],[x,.08,z],'#41474b');};
  if(model==='workbench'||model==='repair'){
    for(let i=0;i<7;i++)box([2.25,.14,.16],[0,1.22,-.51+i*.17],i%2?'#a78352':'#8e6b42');
    for(const x of [-.94,.94])for(const z of [-.43,.43])box([.16,1.18,.16],[x,.59,z],'#61452c');
    for(const z of [-.42,.42])box([2,.14,.13],[0,.3,z],'#5c422d');box([2,.08,.8],[0,.37,0]);
    box([.09,.07,.65],[-.5,1.33,0],'#a68454',[0,.4,0]);box([.3,.17,.18],[-.62,1.43,-.24],'#727c7b');box([.7,.035,.25],[.36,1.32,0],'#9baba7',[0,-.3,0]);
    for(let i=0;i<6;i++)add(new THREE.ConeGeometry(.035,.06,3),[.1+i*.1,1.33,.18],[Math.PI/2,0,0],'#535d60');
    add(new THREE.TorusGeometry(.18,.045,4,12),[.7,.48,0],[Math.PI/2,0,0],'#b6a177');
    if(model==='repair'){for(const x of [-1,1])box([.1,1.2,.1],[x,1.75,-.52]);box([2.2,.15,.12],[0,2.1,-.52]);for(let i=0;i<5;i++){box([.06,.42,.06],[-.7+i*.35,1.8,-.48],'#b18d53');box([.2,.13,.09],[-.7+i*.35,1.99,-.48],'#7c8988');}}
  }else if(model==='forge'){
    box([1.5,.65,1.35],[0,.33,0],'#65685e');add(new THREE.CylinderGeometry(.73,.6,.2,10),[0,.77,0],[0,0,0],'#414848');
    for(let i=0;i<9;i++)add(new THREE.IcosahedronGeometry(.16,0),[Math.sin(i*2.4)*.4,.91,Math.cos(i*2.4)*.4],[0,i,0],i%2?'#dc6928':'#efad46');
    anvil(.85,-.2);box([.14,.5,.14],[-.6,1.1,.15],'#766d56',[0,0,.4]);box([.45,.18,.2],[-.7,1.35,.15],'#7f8989');
  }else{
    add(new THREE.CylinderGeometry(.9,1,.16,12),[0,.08,0],[0,0,0],'#61665e');
    if(model==='furnace'){
      for(let row=0;row<5;row++)for(let i=0;i<12;i++){const a=(i+(row%2)*.5)*Math.PI/6;if(row<3&&Math.cos(a)>.65)continue;box([.42,.29,.25],[Math.sin(a)*.75,.27+row*.3,Math.cos(a)*.75],(i+row)%3?'#77796d':'#949487',[0,a,0]);}
      add(new THREE.ConeGeometry(.87,.5,12),[0,1.86,0],[0,0,0],'#5e665e');add(new THREE.CylinderGeometry(.24,.31,.7,8),[0,2.25,0],[0,0,0],'#74776b');
    }else{
      add(new THREE.ConeGeometry(.95,1.6,10),[0,.9,0],[0,0,0],'#646555');box([.6,.55,.08],[0,.4,.82],'#252b26');add(new THREE.CylinderGeometry(.18,.25,.6,7),[0,1.9,0],[0,0,0],'#72735f');
      for(let i=0;i<4;i++)add(new THREE.CylinderGeometry(.09,.1,1,5),[1.04,.14+i*.16,0],[Math.PI/2,0,0],'#82603e');
    }
    box([.5,.1,.4],[0,.19,.57],'#e39835');box([.5,.25,.06],[0,.46,.45],'#242924');
  }
}
