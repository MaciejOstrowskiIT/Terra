import type {WeatherSimulation} from './WeatherSimulation';
import {clamp01} from './WeatherState';
/** Fixed absolute-time history window: independent of visits, FPS and cache eviction. */
export function surfaceHistory(sim:WeatherSimulation,x:number,z:number,time=sim.time):{wetness:number;snow:number}{let wetness=0,snow=0;const end=Math.floor(time/15)*15;for(let i=23;i>=0;i--){const at=end-i*15;if(at<0)continue;const s=sim.sample(x,z,at);wetness=clamp01(wetness+s.precipitation*(1-s.snow)*.14-.025*(1+s.windSpeed*.03));snow=clamp01(snow+s.precipitation*s.snow*.065-Math.max(0,s.temperature)*.003);}return {wetness,snow};}
