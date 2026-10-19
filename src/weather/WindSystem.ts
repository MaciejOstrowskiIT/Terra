export function gustAt(time:number,x:number,z:number):number{return .85+.1*Math.sin(time*.12+x*.0007)+.05*Math.sin(time*.37-z*.001);}
export function windChill(temperature:number,speed:number,exposure:number):number{return temperature<12?Math.min(12,speed*.4)*Math.max(0,Math.min(1,exposure)):speed*.04*exposure;}
