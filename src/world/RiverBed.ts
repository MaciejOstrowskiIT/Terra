import {hashSeed} from '../utils/SeededRandom';
import {lerp,smoothstep} from '../utils/MathUtils';
const random=(key:string)=>hashSeed(key)/4294967296;
/** Node-derived endpoint depths match every incoming/outgoing reach. */
export function riverNodeDepth(seed:string,x:number,z:number,width:number,flow:number,slope:number,scale:number):number {
  const variation=.45+1.85*random(`${seed}:river-bed-node:${x},${z}`),base=.55+width*.11+Math.log1p(flow)*.15;
  return Math.max(.4,Math.min(6.5,base*variation/(1+Math.sqrt(slope)*.7)))*scale;
}
export function riverReachDepth(a:number,b:number,t:number,phase:number,scale:number):number {
  const window=Math.sin(Math.PI*t)**2,riffles=Math.sin(t*Math.PI*2+phase);
  return Math.max(.35*scale,Math.min(7*scale,lerp(a,b,smoothstep(0,1,t))*(1+window*(.15+.85*riffles))));
}
/** Deeper outer bends and inner gravel bars; all variation vanishes at the banks. */
export function riverBedDepth(depth:number,ratio:number,lateral:number,bend:number,x:number,z:number):number {
  const core=Math.max(0,1-ratio*ratio),gravel=.08*Math.sin(x*.37+Math.sin(z*.14))*Math.sin(z*.29+x*.07);
  return depth*core*(1+.5*bend*lateral+gravel*core);
}
