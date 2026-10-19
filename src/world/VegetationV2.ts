import {seededRandom} from '../utils/SeededRandom';
import type {WorldGenerator} from './WorldGenerator';
import type {Detail,DetailKind,TreeSpecies} from './types';
export function generateVegetationV2(terrain:WorldGenerator&{waterLevel(x:number,z:number):number;waterProximity?(x:number,z:number):{level:number;distance:number}},cx:number,cz:number):Detail[] {
  const c=terrain.config,random=seededRandom(`${c.seed}:g2:vegetation:${cx},${cz}`),details:Detail[]=[],count=Math.floor(c.chunkSize*c.chunkSize/54*c.vegetationDensity);
  for(let i=0;i<count;i++){
    const x=(cx+random())*c.chunkSize,z=(cz+random())*c.chunkSize,roll=random(),variant=random(),scale=.55+random()*1.05,rotation=random()*Math.PI*2,tint=random();
    const s=terrain.surface(x,z),b=terrain.biomes.sample(x,z,s.height,s.slope),water=terrain.waterLevel(x,z);if(s.height<water+.22||s.slope>1.4)continue;
    let kind:DetailKind='grass',species:TreeSpecies|undefined,decoration:Detail['decoration'];
    const harsh=['Desert','Tundra','Mountains','Snowy mountains'].includes(b.name),forest=b.forest;
    if(roll<.065)kind='rock';else if(roll<.12&&s.slope<.65)kind='bush';
    else if(roll<.16+forest*.54&&s.slope<.48&&(!harsh||variant<.16)){
      kind='tree';species=b.name==='Snowy mountains'?'snow-pine':harsh?'dead':b.name==='Pine Forest'?'pine':b.name==='Autumn Forest'?'autumn':variant<.22?'birch':variant<.82?'oak':'pine';
      if(variant>.95){decoration='log';species='dead';}
    }else if(harsh&&variant>.1||s.slope>.65||b.name==='Beaches')continue;
    const proximity=terrain.waterProximity?.(x,z);
    if(kind==='grass')decoration=proximity&&proximity.distance<12&&Math.abs(s.height-proximity.level)<3?'reed':variant<.14?'flower':variant<.3?'shrub':undefined;
    details.push({kind,species,decoration,variant:variant<.2?0:1,x:x-cx*c.chunkSize,y:s.height-.06,z:z-cz*c.chunkSize,scale:kind==='tree'?scale*(variant<.2?.55:1):scale,rotation,tint,spawnIndex:i});
  }
  const food=seededRandom(`${c.seed}:g2:food:${cx},${cz}`);
  for(let i=0;i<Math.floor(c.chunkSize*c.chunkSize/330);i++){
    const x=(cx+food())*c.chunkSize,z=(cz+food())*c.chunkSize,roll=food(),scale=.8+food()*.4,rotation=food()*Math.PI*2,tint=food(),s=terrain.surface(x,z),b=terrain.biomes.sample(x,z,s.height,s.slope);
    if(s.height<terrain.waterLevel(x,z)+.5||s.slope>.55||['Ocean','Snowy mountains','Desert','Mountains','Tundra'].includes(b.name))continue;
    const forest=['Forest','Pine Forest','Autumn Forest'].includes(b.name),kind:DetailKind=forest&&roll<.6?'mushrooms':roll<.83?'berries':'edible-plant';
    details.push({kind,x:x-cx*c.chunkSize,y:s.height,z:z-cz*c.chunkSize,scale,rotation,tint,spawnIndex:i});
  }
  return details;
}
