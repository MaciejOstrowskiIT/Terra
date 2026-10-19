import {lerp,smoothstep} from '../utils/MathUtils';
import {NoiseGenerator} from './NoiseGenerator';
import type {MacroTerrain} from './MacroTerrain';
import type {RegionalHydrology,WaterSample} from './RegionalHydrology';
import type {BiomeSample} from './WorldGenerator';
import type {BiomeName} from './types';
type RGB=[number,number,number];
export const biomeColors:Record<BiomeName,RGB>={'Grasslands':[.19,.30,.095],Forest:[.08,.20,.09],'Pine Forest':[.055,.135,.105],'Autumn Forest':[.32,.25,.085],Desert:[.58,.45,.26],Mountains:[.29,.30,.27],'Snowy mountains':[.83,.89,.88],Tundra:[.34,.36,.24],Swamp:[.16,.21,.105],Beaches:[.65,.56,.36],Ocean:[.2,.29,.25]};
const blend=(a:RGB,b:RGB,t:number):RGB=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)];
export class ContinentalBiomes {
  private noise:NoiseGenerator;
  constructor(private base:MacroTerrain,private hydro:RegionalHydrology){this.noise=new NoiseGenerator(base.config.seed+':ground:v2');}
  sample(x:number,z:number,height:number,slope:number,water?:WaterSample):BiomeSample {
    const c=this.base.config,climate=this.base.climate(x,z,height),context=water??this.hydro.sample(x,z,height),alt=(height-c.seaLevel)/Math.max(1,c.heightScale);
    const temperature=climate.temperature,moisture=Math.min(1,climate.moisture+context.wetland*.2);
    const forest=smoothstep(.4,.64,moisture)*(1-smoothstep(.5,.85,alt))*(1-smoothstep(.65,1.4,slope));
    const pine=1-smoothstep(.3,.49,temperature),autumn=(1-smoothstep(.44,.57,temperature))*(1-pine),desert=smoothstep(.54,.72,temperature)*(1-smoothstep(.35,.46,moisture));
    const mountain=Math.max(smoothstep(.46,.95,alt),smoothstep(.55,1.25,slope)),snow=smoothstep(.62+temperature*.35,.85+temperature*.35,alt)*(1-smoothstep(1,1.8,slope));
    const tundra=(1-smoothstep(.26,.4,temperature))*(1-forest*.5),swamp=context.wetland*smoothstep(.54,.74,moisture)*(1-smoothstep(.35,.7,alt));
    const beach=(1-smoothstep(2,11,height-c.seaLevel))*(1-smoothstep(.3,.9,slope));
    let color=blend(biomeColors.Grasslands,biomeColors.Forest,forest);color=blend(color,biomeColors['Pine Forest'],pine*forest);color=blend(color,biomeColors['Autumn Forest'],autumn*forest);
    color=blend(color,biomeColors.Desert,desert);color=blend(color,biomeColors.Tundra,tundra);color=blend(color,biomeColors.Swamp,swamp);color=blend(color,biomeColors.Mountains,mountain);color=blend(color,biomeColors['Snowy mountains'],snow);color=blend(color,biomeColors.Beaches,beach);
    const riverBank=1-smoothstep(2,14,Math.abs(context.shore));color=blend(color,moisture>.6?[.18,.16,.10]:[.35,.34,.28],riverBank*(1-snow)*.65);
    const dirt=smoothstep(.28,.65,slope)*(1-mountain)*.25;color=blend(color,[.28,.22,.14],dirt);
    const variation=this.noise.sample(x*.018,z*.018)*.018;color=[Math.max(0,color[0]+variation),Math.max(0,color[1]+variation),Math.max(0,color[2]+variation)];
    let name:BiomeName='Grasslands';if(forest>.45)name=pine>.5?'Pine Forest':autumn>.42?'Autumn Forest':'Forest';if(desert>.42)name='Desert';if(tundra>.5)name='Tundra';if(swamp>.4)name='Swamp';if(mountain>.6)name='Mountains';if(snow>.4)name='Snowy mountains';if(beach>.55)name='Beaches';if(height<c.seaLevel)name='Ocean';
    return {name,color,forest,snow,temperature,moisture,wetland:swamp};
  }
}
