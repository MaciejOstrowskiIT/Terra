import type { Vec3 } from "../building/BuildingRegistry";
import type { WaterSample } from "../water/WaterVolumeSystem";
/** Shared ballistic cast validation; no renderer or browser dependencies. */
export function castFishing(origin:Vec3,direction:Vec3,range:number,
  query:(x:number,y:number,z:number)=>WaterSample,solid:(a:Vec3,b:Vec3)=>number):{point:Vec3;water:WaterSample}|null {
  let previous=origin;
  const horizontal=Math.hypot(direction[0],direction[2]);if(horizontal<.01)return null;
  for(let i=1;i<=48;i++){
    const d=range*i/48,p:Vec3=[origin[0]+direction[0]/horizontal*d,origin[1]+direction[1]*d-.025*d*d,origin[2]+direction[2]/horizontal*d],
      s=query(...p),length=Math.hypot(p[0]-previous[0],p[1]-previous[1],p[2]-previous[2]),hit=solid(previous,p);
    if(s.isInside){
      let lo=0,hi=1,landing=s;
      for(let j=0;j<9;j++){
        const t=(lo+hi)/2,q=query(previous[0]+(p[0]-previous[0])*t,previous[1]+(p[1]-previous[1])*t,previous[2]+(p[2]-previous[2])*t);
        if(q.isInside){hi=t;landing=q;}else lo=t;
      }
      if(hit<hi*length||landing.depth<.25)return null;
      return {point:[previous[0]+(p[0]-previous[0])*hi,landing.surfaceHeight,previous[2]+(p[2]-previous[2])*hi],water:landing};
    }
    if(hit<=length)return null;previous=p;
  }return null;
}
