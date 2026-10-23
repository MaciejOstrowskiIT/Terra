import { beforeAll,afterAll,it,expect } from "vitest";
import { execFileSync } from "node:child_process";
import { Client,type Room } from "@colyseus/sdk";
import { createGameServer } from "../server/Server";
import { serverConfig } from "../server/Config";
import { MemoryDatabase,PostgresDatabase } from "../server/Database";
import { randomUUID } from "node:crypto";
import { NetworkWorld } from "../src/network/State";
import { PROTOCOL_VERSION,SIMULATION_REVISION,idleMove,type SelfState } from "../src/network/Protocol";
import { InterpolationBuffer } from "../src/network/Interpolation";
import { matchMaker } from "@colyseus/core";
import type { GameRoom } from "../server/GameRoom";
import type { GameCommand,ActionResult } from "../src/network/Protocol";
import { resourceId } from "../src/resources/ResourceIdentity";
const base="http://127.0.0.1:2571";
let game:Awaited<ReturnType<typeof createGameServer>>;
let tokenA:string,tokenB:string;
let a:Room<unknown,NetworkWorld>,b:Room<unknown,NetworkWorld>;
let poseA:SelfState,poseB:SelfState;
const authority=()=>matchMaker.getLocalRoomById(game.roomId) as GameRoom;
async function action(client:Room<unknown,NetworkWorld>,name:string,command:GameCommand):Promise<ActionResult> {
  const id=[...client.state.players].find(([,p])=>p.name===name)![0];
  const seq=authority().simulation.domain.players.get(id)!.actionSeq+1;
  return new Promise(resolve=>{const off=client.onMessage<ActionResult>("actionResult",r=>{if(r.seq===seq){off();resolve(r);}});client.send("action",{seq,command});});
}
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function until(predicate:()=>boolean,timeout=15000) {
  const start=Date.now();while(!predicate()){if(Date.now()-start>timeout)throw new Error("Timed out");await sleep(20);}
}
async function join(token:string,name="Explorer",override:Record<string,unknown>={}) {
  const room=await new Client(base).joinById<NetworkWorld>(game.roomId,{
    protocol:PROTOCOL_VERSION,revision:SIMULATION_REVISION,content:game.content,token,name,...override,
  },NetworkWorld);
  room.onMessage("*",()=>{});
  return room;
}
beforeAll(async()=>{
  execFileSync(process.execPath,["scripts/build-server.mjs"]);
  const database=process.env.TEST_DATABASE_URL?new PostgresDatabase(process.env.TEST_DATABASE_URL):new MemoryDatabase();
  if(database instanceof PostgresDatabase)await database.migrate();
  game=await createGameServer(serverConfig({PORT:"2571",WORLD_SEED:"ggagag",WORLD_ID:`test-${randomUUID()}`}),database);
  tokenA=(await(await fetch(`${base}/guest`,{method:"POST"})).json()).token;
  tokenB=(await(await fetch(`${base}/guest`,{method:"POST"})).json()).token;
  [a,b]=await Promise.all([join(tokenA,"One"),join(tokenB,"Two")]);
  a.onMessage<SelfState>("self",s=>{poseA=s;});b.onMessage<SelfState>("self",s=>{poseB=s;});
  await until(()=>!!poseA&&!!poseB&&a.state.players.size===2&&b.state.players.size===2);
},30000);
afterAll(async()=>{await a?.leave();await b?.leave();await game?.stop();},20000);
it("runs headlessly, admits two clients and synchronizes the same seed/players",async()=>{
  expect(typeof document).toBe("undefined");
  expect((await fetch(`${base}/healthz`)).status).toBe(200);
  expect(a.state.players.size).toBe(2);expect(b.state.players.size).toBe(2);
  expect(a.state.players.get([...b.state.players.keys()][0])).toBeDefined();
});
it("rejects forged identities, protocol/content mismatches and duplicate connections",async()=>{
  await expect(join("x".repeat(43))).rejects.toThrow();
  await expect(join(tokenA)).rejects.toThrow(/already connected/);
  await expect(join(tokenA,"One",{protocol:999})).rejects.toThrow();
  await expect(join(tokenA,"One",{content:"a".repeat(64)})).rejects.toThrow(/manifest mismatch/);
  expect((await fetch(`${base}/matchmake/create/survival`,{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})).status).toBe(403);
});
it("moves only from numbered inputs, bounds speed and publishes to the other client",async()=>{
  const start={...poseA};let seq=poseA.seq;
  for(let i=0;i<30;i++){a.send("input",{...idleMove(),seq:++seq,z:-1,yaw:0});await sleep(34);}
  await until(()=>poseA.seq>=seq);
  const distance=Math.hypot(poseA.x-start.x,poseA.z-start.z);
  expect(distance).toBeGreaterThan(.2);expect(distance).toBeLessThan(8);
  const id=[...a.state.players].find(([,p])=>p.name==="One")![0];
  await until(()=>Math.abs(b.state.players.get(id)!.z-poseA.z)<.8);
});
it("rejects client-supplied position snapshots and resumes a stable identity",async()=>{
  const token=(await(await fetch(`${base}/guest`,{method:"POST"})).json()).token;
  const attacker=await join(token,"Invalid");
  let left=false;attacker.onLeave(()=>{left=true;});
  attacker.send("input",{...idleMove(),seq:1,position:[10000,10000,10000]});
  await until(()=>left);
  const id=[...a.state.players].find(([,p])=>p.name==="One")![0], old={...poseA};
  await a.leave();await sleep(100);a=await join(tokenA,"One");
  a.onMessage<SelfState>("self",s=>{poseA=s;});
  await until(()=>a.state.players.has(id));
  expect(Math.hypot(a.state.players.get(id)!.x-old.x,a.state.players.get(id)!.z-old.z)).toBeLessThan(1);
});
it("interpolates a bounded buffer and wraps yaw over the shortest arc",()=>{
  const buffer=new InterpolationBuffer(100);
  buffer.push({...poseA,tick:1,x:0,yaw:Math.PI-.1},1000);
  buffer.push({...poseA,tick:2,x:10,yaw:-Math.PI+.1},1100);
  expect(buffer.sample(1150)!.x).toBeCloseTo(5);
  expect(Math.abs(buffer.sample(1150)!.yaw)).toBeCloseTo(Math.PI);
});
it("serializes simultaneous harvesting so the last resource reward is awarded once",async()=>{
  const room=authority(),sim=room.simulation,domain=sim.domain;
  const idA=[...a.state.players].find(([,p])=>p.name==="One")![0];
  const idB=[...b.state.players].find(([,p])=>p.name==="Two")![0];
  let target="";
  for(const [key,chunk]of sim.terrain.chunks){
    const [cx,cz]=key.split(",").map(Number);
    const index=chunk.details.findIndex(d=>d.kind==="bush");if(index<0)continue;
    const detail=chunk.details[index],x=cx*128+detail.x,z=cz*128+detail.z;
    const hit=sim.physics.ground(x,z+1.5,10000);if(!hit)continue;
    for(const id of [idA,idB]){
      const actor=sim.players.get(id)!;
      actor.controller.teleport(x,10000-hit.timeOfImpact+.03,z+1.5);
      actor.input.yaw=0;actor.input.pitch=Math.atan2(detail.y+detail.scale*.5-(10000-hit.timeOfImpact+1.65),1.5);
    }
    const probe=domain.viewRay(sim.players.get(idA)!,3);
    const length=Math.hypot(1.5,detail.y+detail.scale*.5-(10000-hit.timeOfImpact+1.65));
    if(length>2.7||(probe&&probe.timeOfImpact<length-Math.max(.5,detail.scale*.8)))continue;
    target=resourceId(sim.config.WORLD_SEED,"bush",cx,cz,detail.spawnIndex??index,128,sim.generator.version);
    domain.mutations.set(target,{id:target,kind:"bush",chunkX:cx,chunkZ:cz,health:1,maxHealth:40,removed:false,awarded:9,totalYield:10});
    break;
  }
  expect(target).not.toBe("");
  const before=[idA,idB].reduce((n,id)=>n+domain.players.get(id)!.inventory.count("fiber"),0);
  const results=await Promise.all([action(a,"One",{type:"harvest",target}),action(b,"Two",{type:"harvest",target})]);
  expect(results.filter(r=>r.ok),JSON.stringify(results)).toHaveLength(1);
  expect(domain.mutations.get(target)!.removed).toBe(true);
  expect([idA,idB].reduce((n,id)=>n+domain.players.get(id)!.inventory.count("fiber"),0)-before).toBe(1);
});
it("uses existing crafting reservations and rejects duplicate operations",async()=>{
  const room=authority(),sim=room.simulation;
  const id=[...a.state.players].find(([,p])=>p.name==="One")![0],p=sim.domain.players.get(id)!;
  // Trusted fixture setup; no equivalent grant command exists on the protocol.
  sim.domain.withPlayer(id,()=>{p.inventory.add("wood",20);p.inventory.add("stone",20);});
  const request=await action(a,"One",{type:"craft",recipe:"stone-axe",quantity:1});
  expect(request.ok).toBe(true);
  const old=p.actionSeq;
  a.send("action",{seq:old,command:{type:"craft",recipe:"stone-axe",quantity:1}});
  await until(()=>p.inventory.count("stone-axe")===1,10000);
  expect(p.inventory.count("stone-axe")).toBe(1);
  expect(p.inventory.count("wood")).toBe(15);
  expect(p.inventory.count("stone")).toBe(15);
});
