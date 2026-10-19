import {hashSeed} from '../utils/SeededRandom';
import type {MacroTerrain} from './MacroTerrain';
import type {RegionalHydrology,RiverEdge,Lake} from './RegionalHydrology';
import type {RegionInfo} from './WorldGenerator';
export interface Macroregion extends RegionInfo {x:number;z:number;edges:RiverEdge[];waterBodies:Lake[]}
/** Descriptors contain only data derived from world coordinates, with a strict LRU cap. */
export class MacroregionCache {
  readonly size=1536;readonly capacity=24;private cache=new Map<string,Macroregion>();
  constructor(private base:MacroTerrain,private hydro:RegionalHydrology){}
  get count():number{return this.cache.size;}
  get(x:number,z:number):Macroregion {
    const mx=Math.floor(x/this.size),mz=Math.floor(z/this.size),key=`${mx},${mz}`,old=this.cache.get(key);if(old){this.cache.delete(key);this.cache.set(key,old);return old;}
    const fields=this.base.fields((mx+.5)*this.size,(mz+.5)*this.size),climate=this.base.climate((mx+.5)*this.size,(mz+.5)*this.size,fields.height),edges:RiverEdge[]=[],waterBodies:Lake[]=[];
    for(let iz=mz*8;iz<(mz+1)*8;iz++)for(let ix=mx*8;ix<(mx+1)*8;ix++){const f=this.hydro.feature(ix,iz);if(f.river)edges.push(f.river);if(f.lake)waterBodies.push(f.lake);}
    const terrain=fields.continentalness<-.15?'Coastal archipelago':fields.peaks>.15?'Mountain range':fields.plateau>.45?'Plateau country':climate.moisture>.64?'Wet lowlands':'Rolling valleys';
    const adjectives=['Amber','Silver','Misty','Ancient','Windward','Copper','Quiet','Wild'],name=`${adjectives[hashSeed(this.base.config.seed+key)%adjectives.length]} ${terrain.toLowerCase()}`;
    const region:Macroregion={id:`g2:${mx},${mz}`,x:mx,z:mz,name,terrain,temperature:climate.temperature,moisture:climate.moisture,elevation:fields.height,biomes:climate.temperature<.35?['Tundra','Pine Forest','Snowy mountains']:climate.moisture<.4?['Desert','Grasslands','Mountains']:['Forest','Autumn Forest','Grasslands','Swamp'],rivers:edges.length,lakes:waterBodies.length,edges,waterBodies};
    this.cache.set(key,region);if(this.cache.size>this.capacity)this.cache.delete(this.cache.keys().next().value!);return region;
  }
}
