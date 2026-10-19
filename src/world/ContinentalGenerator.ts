import {MacroTerrain} from './MacroTerrain';
import {RegionalHydrology,type WaterSample} from './RegionalHydrology';
import {MacroregionCache} from './MacroregionCache';
import {ContinentalBiomes,biomeColors} from './ContinentalBiomes';
import {generateVegetationV2} from './VegetationV2';
import type {ChunkData,WorldConfig} from './types';
import type {WorldGenerator,Surface} from './WorldGenerator';
interface WaterVertex {x:number;z:number;level:number;value:number}
export class ContinentalGenerator implements WorldGenerator {
  readonly version=2 as const;readonly base:MacroTerrain;readonly hydrology:RegionalHydrology;readonly regions:MacroregionCache;readonly biomes:ContinentalBiomes;
  constructor(readonly config:WorldConfig){this.base=new MacroTerrain(config);this.hydrology=new RegionalHydrology(this.base,config);this.regions=new MacroregionCache(this.base,this.hydrology);this.biomes=new ContinentalBiomes(this.base,this.hydrology);}
  point(x:number,z:number):WaterSample{return this.hydrology.sample(x,z,this.base.height(x,z));}
  height(x:number,z:number):number{return this.point(x,z).height;}
  waterLevel(x:number,z:number):number {const s=this.point(x,z);return s.shore<=0?Math.max(this.config.seaLevel,s.level):this.config.seaLevel;}
  waterProximity(x:number,z:number):{level:number;distance:number}{const s=this.point(x,z);return {level:s.level,distance:Math.max(0,s.shore)};}
  surface(x:number,z:number):Surface {const dx=(this.height(x+.8,z)-this.height(x-.8,z))/1.6,dz=(this.height(x,z+.8)-this.height(x,z-.8))/1.6,inv=1/Math.hypot(dx,1,dz);return {height:this.height(x,z),slope:Math.hypot(dx,dz),normal:[-dx*inv,inv,-dz*inv]};}
  generateChunk(cx:number,cz:number,includeDetails=true,segments=this.config.resolution):ChunkData {
    this.regions.get((cx+.5)*this.config.chunkSize,(cz+.5)*this.config.chunkSize);
    const waterPositions=this.waterGeometry(cx,cz);
    const n=waterPositions.length?Math.max(segments,32):segments,size=this.config.chunkSize,step=size/n,halo=Math.max(1,Math.round(8/step)),stride=n+1+halo*2,grid=new Float64Array(stride*stride),count=(n+1)**2;
    // A shared 8 m derivative stencil gives identical normals/colors across LOD boundaries.
    for(let z=-halo;z<=n+halo;z++)for(let x=-halo;x<=n+halo;x++)grid[(z+halo)*stride+x+halo]=this.height(cx*size+x*step,cz*size+z*step);
    const positions=new Float32Array(count*3),normals=new Float32Array(count*3),colors=new Float32Array(count*3),biomeColor=new Float32Array(count*3),indices=new Uint32Array(n*n*6);
    for(let iz=0;iz<=n;iz++)for(let ix=0;ix<=n;ix++){
      const x=cx*size+ix*step,z=cz*size+iz*step,g=(iz+halo)*stride+ix+halo,h=grid[g],dx=Math.abs(halo*step-8)<1e-6?(grid[g+halo]-grid[g-halo])/16:(this.height(x+8,z)-this.height(x-8,z))/16,dz=Math.abs(halo*step-8)<1e-6?(grid[g+halo*stride]-grid[g-halo*stride])/16:(this.height(x,z+8)-this.height(x,z-8))/16,inv=1/Math.hypot(dx,1,dz),i=(iz*(n+1)+ix)*3,b=this.biomes.sample(x,z,h,Math.hypot(dx,dz));
      positions.set([ix*step,h,iz*step],i);normals.set([-dx*inv,inv,-dz*inv],i);colors.set(b.color,i);biomeColor.set(biomeColors[b.name],i);
    }
    for(let z=0;z<n;z++)for(let x=0;x<n;x++){const a=z*(n+1)+x,d=a+n+1;indices.set([a,d,a+1,a+1,d,d+1],(z*n+x)*6);}
    return {positions,normals,colors,biomeColors:biomeColor,indices,waterPositions,details:includeDetails?generateVegetationV2(this,cx,cz):[]};
  }
  private waterGeometry(cx:number,cz:number):Float32Array {
    // Identical water tessellation at every terrain LOD keeps shore clipping continuous.
    const n=32,size=this.config.chunkSize,vertices:WaterVertex[]=[],out:number[]=[];
    for(let z=0;z<=n;z++)for(let x=0;x<=n;x++){const wx=(cx+x/n)*size,wz=(cz+z/n)*size,s=this.point(wx,wz),inland=s.level>this.config.seaLevel+.03;vertices.push({x:x/n*size,z:z/n*size,level:s.level-.025,value:inland?Math.min(-s.shore,s.level-s.height-.04):-1000});}
    const clip=(triangle:WaterVertex[])=>{const polygon:WaterVertex[]=[];for(let i=0;i<3;i++){const a=triangle[i],b=triangle[(i+1)%3];if(a.value>=0)polygon.push(a);if((a.value>=0)!==(b.value>=0)){const t=a.value/(a.value-b.value);polygon.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,level:a.level+(b.level-a.level)*t,value:0});}}
      for(let i=1;i<polygon.length-1;i++)for(const v of [polygon[0],polygon[i],polygon[i+1]])out.push(v.x,v.level,v.z);
    };
    for(let z=0;z<n;z++)for(let x=0;x<n;x++){const a=z*(n+1)+x,d=a+n+1;clip([vertices[a],vertices[d],vertices[a+1]]);clip([vertices[a+1],vertices[d],vertices[d+1]]);}
    return new Float32Array(out);
  }
}
